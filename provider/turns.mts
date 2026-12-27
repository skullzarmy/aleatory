/**
 * Whose turn it is to sign with the agent's key.
 *
 * An account has one counter, and a block takes one operation from it, so two
 * loops signing with one key knock each other's operations out unless they take
 * turns. The daemon publishes pieces and, on our own provider, mints stamp
 * cards. Pieces come first: no card is sent while a piece is in hand, and a
 * piece waits only for a card that was already on its way when it was found.
 * With no cards to mint, a piece goes straight through.
 */
export class Turns {
    private pieces = 0;
    private card: Promise<void> | null = null;
    private waiting: (() => void)[] = [];

    private changed() {
        for (const go of this.waiting.splice(0)) go();
    }

    /** Keeps cards back until the function it answers is called. */
    hold(): () => void {
        this.pieces++;
        let held = true;
        return () => {
            if (!held) return;
            held = false;
            this.pieces--;
            this.changed();
        };
    }

    async forPiece<T>(sign: () => Promise<T>): Promise<T> {
        const release = this.hold();
        try {
            if (this.card) await this.card;
            return await sign();
        } finally {
            release();
        }
    }

    async forCards<T>(sign: () => Promise<T>): Promise<T> {
        while (this.pieces > 0 || this.card) {
            await new Promise<void>((resolve) => this.waiting.push(resolve));
        }
        const signing = sign();
        this.card = signing.then(
            () => {},
            () => {},
        );
        try {
            return await signing;
        } finally {
            this.card = null;
            this.changed();
        }
    }
}

/** The one agent this process signs as. */
export const agentTurns = new Turns();
