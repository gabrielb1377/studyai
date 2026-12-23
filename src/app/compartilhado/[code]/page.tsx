import { SharedImport } from "@/features/sharing/SharedImport";

export default async function SharedPage({ params }: { params: Promise<{ code: string }> }) {
  return <SharedImport code={(await params).code} />;
}
