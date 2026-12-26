/** Writes a card's record, the bytes its token carries. The layout is in `genuary-card-art.ts`. */
import { b58DecodeAndCheckPrefix, PrefixV2 } from "@taquito/utils";
import { CARD_FORMAT, cardName, STAMP_KINDS } from "./genuary-card-art";
import type { StampCard } from "./genuary-stamps";

const WALLET_TAGS = [
    PrefixV2.Ed25519PublicKeyHash,
    PrefixV2.Secp256k1PublicKeyHash,
    PrefixV2.P256PublicKeyHash,
    PrefixV2.BLS12_381PublicKeyHash,
] as const;

const hex = (bytes: Iterable<number>) => Buffer.from([...bytes]).toString("hex");

function stamp(kind: (typeof STAMP_KINDS)[number], day: number, payload: Uint8Array | null) {
    return hex([(STAMP_KINDS.indexOf(kind) << 5) | day, ...(payload ?? [])]);
}

/** `name` is what goes on the card, as `cardName` answers it. */
export function writeCardRecord(card: StampCard, name = ""): string {
    if (cardName(name) !== name) throw new Error("no card can carry that name");
    const [hash, prefix] = b58DecodeAndCheckPrefix(card.wallet, WALLET_TAGS);
    const stamps = card.days.flatMap(({ day, made, collected }) => [
        ...(collected
            ? [
                  stamp(
                      collected.gold ? "gold" : "collected",
                      day,
                      b58DecodeAndCheckPrefix(collected.seed, [PrefixV2.OperationHash], true),
                  ),
              ]
            : []),
        ...(made
            ? [
                  made.generator
                      ? stamp(
                            "made",
                            day,
                            b58DecodeAndCheckPrefix(made.generator, [PrefixV2.ContractHash], true),
                        )
                      : stamp("emailed", day, null),
              ]
            : []),
    ]);
    const letters = Buffer.from(name, "ascii");
    return (
        hex([CARD_FORMAT, 0, WALLET_TAGS.indexOf(prefix as never), ...hash]) +
        hex([letters.length, ...letters]) +
        stamps.join("")
    );
}
