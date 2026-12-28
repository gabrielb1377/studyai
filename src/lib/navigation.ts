import { BookOpen, Bot, BrainCircuit, Calendar, Database, FlaskConical, FolderTree, Gamepad2, GraduationCap, House, Library, Settings, Target, Upload, UserRound, UsersRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavigationItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
  advanced?: boolean;
  compact?: boolean;
};

export const navigation = [
  {
    href: "/",
    label: "Dashboard",
    icon: House,
    description: "Seu ponto de partida",
  },
  {
    href: "/biblioteca",
    label: "Biblioteca",
    icon: Library,
    description: "Um lugar para seus materiais",
  },
  {
    href: "/estudo",
    label: "Estudo",
    icon: BookOpen,
    description: "Seu espaço para aprender",
  },
  {
    href: "/academy",
    label: "Academy",
    icon: GraduationCap,
    description: "Estude qualquer tema sem importar arquivos",
  },
  {
    href: "/provas",
    label: "Semana de Prova",
    icon: Calendar,
    description: "Planeje suas revisões e provas",
  },
  {
    href: "/planejamento",
    label: "Planejamento",
    icon: Target,
    description: "Metas, prioridades e cronograma",
  },
  {
    href: "/aprendizagem",
    label: "Aprendizagem",
    icon: BrainCircuit,
    description: "Dificuldades, erros e revisões direcionadas",
  },
  {
    href: "/lab",
    label: "Laboratório",
    icon: FlaskConical,
    description: "Pratique código, SQL e diagramas",
  },
  {
    href: "/arcade",
    label: "Arcade",
    icon: Gamepad2,
    description: "Jogos com seus cartões e resumos",
  },
  {
    href: "/modulos",
    label: "Módulos",
    icon: Gamepad2,
    description: "Jogos de revisão, progresso e ferramentas avançadas",
    advanced: true,
  },
  {
    href: "/tutor",
    label: "Tutor IA",
    icon: Bot,
    description: "Seu assistente de estudo",
  },
  {
    href: "/salas",
    label: "Salas",
    icon: UsersRound,
    description: "Estude e compartilhe em grupo",
  },
  {
    href: "/importar",
    label: "Importar",
    icon: Upload,
    description: "Adicionar materiais à biblioteca",
    compact: true,
  },
  {
    href: "/organizar",
    label: "Organizar",
    icon: FolderTree,
    description: "Revisar a estrutura dos materiais",
    advanced: true,
  },
  {
    href: "/storage",
    label: "Diagnóstico",
    icon: Database,
    description: "Armazenamento e dados técnicos",
    advanced: true,
  },
  {
    href: "/configuracoes",
    label: "Configurações",
    icon: Settings,
    description: "Deixe o espaço com a sua cara",
  },
  {
    href: "/conta",
    label: "Conta",
    icon: UserRound,
    description: "Sincronização e segurança",
  },
] satisfies NavigationItem[];

export const navigationGroups = [
  { label: "Estudar", routes: ["/", "/biblioteca", "/estudo", "/academy", "/importar"] },
  { label: "Praticar e acompanhar", routes: ["/provas", "/lab", "/arcade", "/planejamento", "/aprendizagem", "/modulos"] },
  { label: "Assistência e colaboração", routes: ["/tutor", "/salas"] },
  { label: "Preferências e dados", routes: ["/configuracoes", "/conta", "/organizar", "/storage"] },
];

export function isNavigationCurrent(pathname: string, href: string) {
  return href === "/" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}
