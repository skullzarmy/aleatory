import { LoadingLabel } from "@/components/Skeleton";

export default function Loading() {
    return (
        <div className="mx-auto max-w-7xl px-4 py-6">
            <LoadingLabel what="Aleatory" />
            <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-2 xl:grid-cols-12">
                <div className="space-y-3 xl:col-span-5">
                    <div className="pending-shimmer h-10 w-3/4 rounded" aria-hidden />
                    <div className="pending-shimmer h-10 w-2/3 rounded" aria-hidden />
                    <div className="pending-shimmer h-5 w-1/2 rounded" aria-hidden />
                </div>
                <div className="flex justify-center xl:col-span-7">
                    <div
                        className="pending-shimmer aspect-square w-[72vw] max-w-[332px] rounded-xl"
                        aria-hidden
                    />
                </div>
            </div>
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="pending-shimmer h-[300px] rounded-xl" aria-hidden />
                <div className="pending-shimmer h-[300px] rounded-xl" aria-hidden />
            </div>
        </div>
    );
}
