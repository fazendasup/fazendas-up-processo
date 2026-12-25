import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";

import { cn } from "@/lib/utils";
import { TooltipInfo } from "@/components/ui/TooltipInfo";

function Label({
  className,
  help,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root> & { help?: React.ReactNode }) {
  const label = (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
  if (!help) return label;

  // O botão é irmão do rótulo para não ativar o campo ao consultar a ajuda.
  return (
    <span className="flex items-center gap-1">
      {label}
      <TooltipInfo label={typeof props.children === "string" ? props.children : undefined}>
        {help}
      </TooltipInfo>
    </span>
  );
}

export { Label };
