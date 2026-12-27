"""Test suite for `stamp_card.py`. Run:

    SMARTPY_OUTPUT_DIR=contract/output python3 contract/tests_stamp_card.py

Exit 0 means every scenario passed.
"""

import sys, os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import smartpy as sp
from stamp_card import stamp_card

_META = sp.big_map({"": sp.bytes("0x00")})
_CODE = sp.bytes("0x3c68746d6c3e")
_URI = sp.bytes("0x697066733a2f2f516d43617264")
_STAMPS = sp.bytes("0x010203")

admin = sp.test_account("Admin")
minter = sp.test_account("Minter")
alice = sp.test_account("Alice")
bob = sp.test_account("Bob")
carol = sp.test_account("Carol")


def _deploy(name):
    scenario = sp.test_scenario(name, stamp_card)
    c = stamp_card.AleatoryStampCard(
        administrator=admin.address,
        minter=minter.address,
        code=_CODE,
        metadata=_META,
    )
    scenario += c
    return scenario, c


def _card(account, uri=_URI, stamps=_STAMPS):
    return sp.record(to_=account.address, metadata_uri=uri, stamps=stamps)


def _send(c, token_id, from_, to_, sender, **kw):
    c.transfer(
        [
            sp.record(
                from_=from_.address,
                txs=[sp.record(to_=to_.address, token_id=token_id, amount=1)],
            )
        ],
        _sender=sender,
        **kw
    )


@sp.add_test()
def cards_go_to_the_wallets_that_earned_them():
    sc, c = _deploy("cards_go_to_the_wallets_that_earned_them")
    c.mint([_card(alice), _card(bob, stamps=sp.bytes("0x0102"))], _sender=minter)
    sc.verify(c.data.ledger[0] == alice.address)
    sc.verify(c.data.ledger[1] == bob.address)
    sc.verify(c.data.claimed[alice.address] == 0)
    sc.verify(c.data.claimed[bob.address] == 1)
    sc.verify(c.data.next_token_id == 2)
    sc.verify(c.data.token_metadata[1].token_info[""] == _URI)
    sc.verify(
        c.data.token_metadata[1].token_info["aleatory:stamps"]
        == sp.bytes("0x0102")
    )
    c.mint([], _sender=minter)
    sc.verify(c.data.next_token_id == 2)


@sp.add_test()
def one_card_per_wallet():
    sc, c = _deploy("one_card_per_wallet")
    c.mint([_card(alice)], _sender=minter)
    c.mint([_card(alice)], _sender=minter, _valid=False, _exception="ALREADY_CLAIMED")
    # Twice in one call.
    c.mint(
        [_card(bob), _card(bob)],
        _sender=minter,
        _valid=False,
        _exception="ALREADY_CLAIMED",
    )
    # And one repeat fails its neighbours too, so nothing is half done.
    c.mint(
        [_card(bob), _card(alice)],
        _sender=minter,
        _valid=False,
        _exception="ALREADY_CLAIMED",
    )
    sc.verify(~c.data.claimed.contains(bob.address))
    # Giving the card away leaves the claim used, and holding somebody else's
    # card does not use up your own.
    _send(c, 0, alice, bob, alice)
    c.mint([_card(alice)], _sender=minter, _valid=False, _exception="ALREADY_CLAIMED")
    c.mint([_card(bob)], _sender=minter)
    sc.verify(c.data.ledger[0] == bob.address)
    sc.verify(c.data.ledger[1] == bob.address)


@sp.add_test()
def only_the_minter_mints():
    sc, c = _deploy("only_the_minter_mints")
    for who in [admin, alice]:
        c.mint([_card(alice)], _sender=who, _valid=False, _exception="NOT_MINTER")
    # The immediate caller is what counts, so signing for some other contract
    # that calls in here gives it nothing.
    c.mint(
        [_card(alice)],
        _sender=alice,
        _source=minter,
        _valid=False,
        _exception="NOT_MINTER",
    )
    c.mint(
        [_card(alice)],
        _sender=minter,
        _amount=sp.mutez(1),
        _valid=False,
        _exception="TEZ_NOT_ACCEPTED",
    )
    c.mint(
        [_card(alice, uri=sp.bytes("0x"))],
        _sender=minter,
        _valid=False,
        _exception="EMPTY_METADATA_URI",
    )
    c.mint(
        [_card(alice, stamps=sp.bytes("0x"))],
        _sender=minter,
        _valid=False,
        _exception="NO_STAMPS",
    )


@sp.add_test()
def the_minter_holds_no_other_power():
    sc, c = _deploy("the_minter_holds_no_other_power")
    c.mint([_card(alice)], _sender=minter)
    for who in [minter, alice]:
        c.set_minter(who.address, _sender=who, _valid=False, _exception="NOT_ADMIN")
        c.set_paused(True, _sender=who, _valid=False, _exception="NOT_ADMIN")
        c.propose_admin(who.address, _sender=who, _valid=False, _exception="NOT_ADMIN")
        c.accept_admin(_sender=who, _valid=False, _exception="NOT_PROPOSED_ADMIN")
    # Neither key can move a card.
    _send(c, 0, alice, minter, minter, _valid=False, _exception="FA2_NOT_OPERATOR")
    _send(c, 0, alice, admin, admin, _valid=False, _exception="FA2_NOT_OPERATOR")


@sp.add_test()
def a_leaked_minter_is_cut_off():
    sc, c = _deploy("a_leaked_minter_is_cut_off")
    c.mint([_card(alice)], _sender=minter)
    c.set_paused(True, _sender=admin)
    c.mint([_card(bob)], _sender=minter, _valid=False, _exception="PAUSED")
    # A pause is on minting alone.
    _send(c, 0, alice, carol, alice)
    fresh = sp.test_account("Fresh")
    c.set_minter(fresh.address, _sender=admin)
    c.set_paused(False, _sender=admin)
    c.mint([_card(bob)], _sender=minter, _valid=False, _exception="NOT_MINTER")
    c.mint([_card(bob)], _sender=fresh)
    sc.verify(c.data.ledger[1] == bob.address)


@sp.add_test()
def administration_moves_in_two_steps():
    sc, c = _deploy("administration_moves_in_two_steps")
    c.propose_admin(bob.address, _sender=admin)
    c.accept_admin(_sender=carol, _valid=False, _exception="NOT_PROPOSED_ADMIN")
    # Until it is accepted, nothing has moved.
    c.set_paused(True, _sender=bob, _valid=False, _exception="NOT_ADMIN")
    c.accept_admin(_sender=bob)
    c.set_paused(True, _sender=bob)
    c.set_paused(False, _sender=admin, _valid=False, _exception="NOT_ADMIN")
    c.accept_admin(_sender=bob, _valid=False, _exception="NOT_PROPOSED_ADMIN")
    for call in [
        lambda **kw: c.set_minter(bob.address, **kw),
        lambda **kw: c.set_paused(True, **kw),
        lambda **kw: c.propose_admin(bob.address, **kw),
        lambda **kw: c.accept_admin(**kw),
    ]:
        call(
            _sender=bob,
            _amount=sp.mutez(1),
            _valid=False,
            _exception="TEZ_NOT_ACCEPTED",
        )


@sp.add_test()
def a_card_is_an_ordinary_fa2_token():
    sc, c = _deploy("a_card_is_an_ordinary_fa2_token")
    c.mint([_card(alice)], _sender=minter)
    _send(c, 0, alice, bob, bob, _valid=False, _exception="FA2_NOT_OPERATOR")
    c.update_operators(
        [
            sp.variant.add_operator(
                sp.record(owner=alice.address, operator=carol.address, token_id=0)
            )
        ],
        _sender=alice,
    )
    _send(c, 0, alice, bob, carol)
    sc.verify(c.data.ledger[0] == bob.address)
    sc.verify_equal(
        c.get_balance_of([sp.record(owner=bob.address, token_id=0)]),
        [sp.record(request=sp.record(owner=bob.address, token_id=0), balance=1)],
    )
