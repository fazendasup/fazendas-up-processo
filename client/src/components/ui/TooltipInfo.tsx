import { useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Props = {
  id?: string;
  label?: string;
} & ({ text: string; children?: never } | { children: ReactNode; text?: never });

/** Ajuda opcional. Mantenha erros, avisos e resultados fora do tooltip. */
export function TooltipInfo({ id, label, text, children }: Props) {
  const [open, setOpen] = useState(false);
  const openBeforePress = useRef(false);

  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={200}>
      <TooltipTrigger
        id={id}
        type="button"
        aria-label={label ? `Ajuda: ${label}` : "Mais informações"}
        className="inline-flex size-6 shrink-0 cursor-help items-center justify-center rounded-full align-middle text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=instant-open]:text-foreground pointer-coarse:size-8"
        onPointerDown={() => {
          // O Radix pode fechar no pointerdown, antes de chegar o clique do toque.
          openBeforePress.current = open;
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(event.detail === 0 ? !open : !openBeforePress.current);
        }}
      >
        <Info aria-hidden="true" className="size-4" />
      </TooltipTrigger>
      <TooltipContent
        sideOffset={5}
        collisionPadding={12}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(false);
        }}
        className="z-[200] max-w-[min(22rem,calc(100vw-1.5rem))] py-2 text-left text-sm leading-snug font-normal tracking-normal text-pretty break-words normal-case"
      >
        {text ?? children}
      </TooltipContent>
    </Tooltip>
  );
}
