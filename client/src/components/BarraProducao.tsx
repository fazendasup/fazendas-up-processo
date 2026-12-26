import { Link, useLocation } from "wouter";
import { ClipboardList, Droplets, FlaskConical, Package } from "lucide-react";
import { useRole } from "@/hooks/useRole";
import { cn } from "@/lib/utils";

const ITENS = [
  { href: "/hoje", label: "Hoje", icon: ClipboardList },
  { href: "/medir", label: "Medir", icon: Droplets },
  { href: "/aplicar", label: "Aplicar", icon: FlaskConical },
  { href: "/estoque", label: "Estoque", icon: Package },
] as const;

const OCULTAR = ["/login", "/privacidade", "/calculadora", "/rastreio", "/terceiros", "/comercial", "/financeiro-cfo"];

export default function BarraProducao() {
  const [location] = useLocation();
  const { canAccessProcesso, isLoggedIn } = useRole();
  const path = location.split("?")[0] ?? "";
  if (!isLoggedIn || !canAccessProcesso) return null;
  if (OCULTAR.some((p) => path === p || path.startsWith(`${p}/`))) return null;

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      aria-label="Atalhos da produção"
    >
      <ul className="grid grid-cols-4">
        {ITENS.map((item) => {
          const ativo = path === item.href || (item.href !== "/hoje" && path.startsWith(item.href));
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium no-underline",
                  ativo ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
