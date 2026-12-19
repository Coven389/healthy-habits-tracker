import { useToast } from "@/hooks/use-toast";

export function Toaster() {
  const { toasts } = useToast();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 left-4 right-4 z-[100] flex w-auto max-w-sm sm:left-auto sm:w-full flex-col gap-2"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          className="pointer-events-auto rounded-md border bg-background p-4 shadow-lg"
        >
          <p className="text-sm font-semibold">{item.title}</p>
          {item.description ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {item.description}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}
