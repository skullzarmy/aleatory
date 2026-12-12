"use client";

import dynamic from "next/dynamic";
import { Wallet } from "lucide-react";
import { useWallet } from "@/context/WalletContext";

const ConnectedAccountMenu = dynamic(
    () => import("./ConnectedAccountMenu").then((m) => m.ConnectedAccountMenu),
    {
        ssr: false,
        loading: () => <div className="h-9 w-24 sm:w-28" aria-hidden />,
    },
);

export function ConnectButton() {
    const { address, connecting, connect, disconnect } = useWallet();

    if (address) {
        return <ConnectedAccountMenu address={address} disconnect={disconnect} />;
    }

    return (
        <button
            type="button"
            onClick={() => void connect()}
            disabled={connecting}
            className="btn-line-primary inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium disabled:opacity-60"
        >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            {connecting ? "Connecting" : "Connect"}
        </button>
    );
}
