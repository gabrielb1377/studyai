/** Remonta a cada rota para a entrada suave (fade + deslocamento curto). */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
