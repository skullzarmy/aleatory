"""The Genuary 2027 stamp card, as a collectible.

One card per wallet, minted to the wallet that earned it. A card is the stamps
themselves: `aleatory:stamps` in its token metadata holds the name its owner put
on it and every stamp it carries, down to the operation that earned each one, and
`code` holds the
program that draws them. Both are written once, so a card can be redrawn from
this contract alone. The `ipfs://` document under `""` is the same picture for
wallets and marketplaces that read nothing else.

The minter is the render provider's agent, a hot key on the machine that runs
it. Here it mints cards and does nothing else: it cannot move one, mint a second
to a wallet, unpause, or name another minter. The administrator pauses it and
replaces it.
Nobody, the administrator included, can change or take a card once it exists.
"""

import smartpy as sp
from smartpy.templates import fa2_lib as fa2

main = fa2.main


@sp.module
def stamp_card():
    import main

    class AleatoryStampCard(
        main.Nft,
        main.OnchainviewBalanceOf,
    ):
        def __init__(self, administrator, minter, code, metadata):
            main.OnchainviewBalanceOf.__init__(self)
            main.Nft.__init__(self, metadata, {}, [])

            self.data.administrator = sp.cast(administrator, sp.address)
            self.data.proposed_admin = sp.cast(None, sp.option[sp.address])
            self.data.minter = sp.cast(minter, sp.address)
            self.data.paused = False
            # The drawing program: one HTML file that turns a card's stamps
            # into its picture. No setter.
            self.data.code = sp.cast(code, sp.bytes)
            # Who has claimed, and which card. Kept apart from the ledger
            # because a card can be given away and its wallet has still had it.
            self.data.claimed = sp.cast(
                sp.big_map(), sp.big_map[sp.address, sp.nat]
            )

        @sp.entrypoint
        def mint(self, cards):
            """(Minter only) Mint cards to the wallets that earned them.

            All or nothing: one wallet that already has its card fails the
            whole call, so a retry of an operation that did land cannot mint
            the rest twice.
            """
            sp.cast(
                cards,
                sp.list[
                    sp.record(
                        to_=sp.address, metadata_uri=sp.bytes, stamps=sp.bytes
                    )
                ],
            )
            assert sp.amount == sp.mutez(0), "TEZ_NOT_ACCEPTED"
            assert sp.sender == self.data.minter, "NOT_MINTER"
            assert not self.data.paused, "PAUSED"
            for card in cards:
                assert not (card.to_ in self.data.claimed), "ALREADY_CLAIMED"
                assert sp.len(card.metadata_uri) > 0, "EMPTY_METADATA_URI"
                assert sp.len(card.stamps) > 0, "NO_STAMPS"
                token_id = self.data.next_token_id
                self.data.claimed[card.to_] = token_id
                self.data.ledger[token_id] = card.to_
                self.data.token_metadata[token_id] = sp.record(
                    token_id=token_id,
                    token_info={
                        "": card.metadata_uri,
                        "aleatory:stamps": card.stamps,
                    },
                )
                self.data.next_token_id += 1

        @sp.entrypoint
        def set_minter(self, minter):
            """(Admin only) Replace the minting key, and so revoke the last one."""
            sp.cast(minter, sp.address)
            assert sp.amount == sp.mutez(0), "TEZ_NOT_ACCEPTED"
            assert sp.sender == self.data.administrator, "NOT_ADMIN"
            self.data.minter = minter

        @sp.entrypoint
        def set_paused(self, new_state):
            """(Admin only) Pause minting. Cards already out move as before."""
            sp.cast(new_state, sp.bool)
            assert sp.amount == sp.mutez(0), "TEZ_NOT_ACCEPTED"
            assert sp.sender == self.data.administrator, "NOT_ADMIN"
            self.data.paused = new_state

        @sp.entrypoint
        def propose_admin(self, new_admin):
            sp.cast(new_admin, sp.address)
            assert sp.amount == sp.mutez(0), "TEZ_NOT_ACCEPTED"
            assert sp.sender == self.data.administrator, "NOT_ADMIN"
            self.data.proposed_admin = sp.Some(new_admin)

        @sp.entrypoint
        def accept_admin(self):
            assert sp.amount == sp.mutez(0), "TEZ_NOT_ACCEPTED"
            assert self.data.proposed_admin == sp.Some(
                sp.sender
            ), "NOT_PROPOSED_ADMIN"
            self.data.administrator = sp.sender
            self.data.proposed_admin = None
