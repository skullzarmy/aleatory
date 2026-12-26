/**
 * The bytes a wallet signs for a message, in hex: the text packed as a Michelson
 * string. They start with 05, which no operation does.
 */
export function messageBytes(message: string): string {
    const text = new TextEncoder().encode(message);
    const hex = (n: number, digits: number) => n.toString(16).padStart(digits, "0");
    return `0501${hex(text.length, 8)}${Array.from(text, (b) => hex(b, 2)).join("")}`;
}
