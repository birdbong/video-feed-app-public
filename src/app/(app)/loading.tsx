export default function Loading() {
  return (
    <div className="animate-pulse">
      <div className="mb-4 flex gap-2">
        <div className="h-10 w-64 rounded-full bg-chip" />
        <div className="h-10 w-28 rounded-full bg-chip" />
      </div>
      <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="space-y-2.5">
            <div className="aspect-video rounded-xl bg-chip" />
            <div className="h-4 w-3/4 rounded bg-chip" />
            <div className="h-3 w-1/2 rounded bg-chip" />
          </div>
        ))}
      </div>
    </div>
  );
}
