/** Where a card's claim stands, as the site tells the page that shows it. */
export type ClaimState =
    /** Before the event ends, or with no contract on this network. */
    | { readonly state: "closed" }
    /** Nobody has pressed claim for this wallet. */
    | { readonly state: "none" }
    /** Fewer stamps than a claim takes. */
    | { readonly state: "short" }
    /** The event's last blocks are still being read. */
    | { readonly state: "settling" }
    /** Waiting for the last day's draw, which holds a stamp of this card. */
    | { readonly state: "draw" }
    | {
          readonly state: "queued" | "minting";
          /** The card's record, as it will be on the token. */
          readonly stamps: string;
          readonly opHash?: string;
      }
    | {
          readonly state: "minted";
          readonly stamps: string;
          readonly tokenId: string;
          readonly opHash?: string;
      };
