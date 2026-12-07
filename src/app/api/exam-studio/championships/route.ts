import { createChampionshipEndpoint, listChampionshipsEndpoint } from "@/server/exam-studio/championshipHttp";

export const runtime = "nodejs";
export const GET = (request: Request) => listChampionshipsEndpoint(request);
export const POST = (request: Request) => createChampionshipEndpoint(request);
