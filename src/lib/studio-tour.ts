export type StudioTourMode = "bridge" | "studio";

export const STUDIO_TOUR_STEPS = [
    {
        id: "code",
        title: "Your code.",
        body: "Everything you write goes here. Swatches and draggable numbers work here too.",
        tool: "code" as const,
    },
    {
        id: "preview",
        title: "Preview and versions.",
        body: "Your piece at one seed, and sixteen more. Choose any version to see it larger.",
        tool: "seeds" as const,
    },
    {
        id: "checks",
        title: "Checks.",
        body: "The three rules, tested properly: Studio draws your piece twice to make sure it comes out the same.",
        tool: "checks" as const,
    },
    {
        id: "params",
        title: "Params.",
        body: "Settings a collector can choose at mint. Leave this empty until you want them.",
        tool: "params" as const,
    },
    {
        id: "drafts",
        title: "Your drafts.",
        body: "Every piece you start lives here, saved in this browser. Export saves a file; Import opens one.",
        tool: "preview" as const,
    },
] as const;

export type StudioTourStep = (typeof STUDIO_TOUR_STEPS)[number];

export const STUDIO_TOUR_OFFER_KEY = "aleatory:studio-tour-offer-dismissed:v1";

export function hasSeenStudioTourOffer(): boolean {
    if (typeof window === "undefined") return true;
    try {
        return window.localStorage.getItem(STUDIO_TOUR_OFFER_KEY) === "1";
    } catch {
        return true;
    }
}

export function markStudioTourOfferSeen(): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(STUDIO_TOUR_OFFER_KEY, "1");
    } catch {
        // Storage blocked or full.
    }
}
