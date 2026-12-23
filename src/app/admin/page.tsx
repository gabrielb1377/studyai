import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {requireActiveSession} from "@/server/auth/http";
import {isAdmin} from "@/server/product/ProductService";
import {AdminPanel} from "@/features/product/AdminPanel";

export const dynamic = "force-dynamic";
export default async function Page() {
  const request = new Request("http://localhost/admin",{headers:await headers()});
  const claims = await requireActiveSession(request).catch(() => null);
  if (!claims || !isAdmin(claims.sub)) notFound();
  return <AdminPanel owner={claims.sub}/>;
}
