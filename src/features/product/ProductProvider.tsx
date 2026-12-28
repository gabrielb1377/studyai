"use client";

import {createContext,useContext,useEffect,useState,type ReactNode} from "react";
import {useAuth} from "@/features/account/AuthProvider";
import {AuthClient} from "@/features/account/AuthClient";
import {SessionOperationManager} from "@/features/account/SessionOperationManager";
import {basic,type Access} from "./contract";

const Product = createContext<Access>(basic);
export const useProduct = () => useContext(Product);
export async function productRequest<T>(owner:string,url:string,body?:unknown) {
  const operation = SessionOperationManager.start(owner);
  try {
    const result = await AuthClient.request<T>(url,{operation,cache:"no-store",...(body ? {method:"POST",body:JSON.stringify(body)}:{})});
    operation.assertCurrent();return result;
  } finally {operation.release();}
}
export function ProductProvider({children}:{children:ReactNode}) {
  const {session,isLoading} = useAuth();
  const user = session?.user.id;
  const [state,setState] = useState<{owner?:string;access:Access}>();
  useEffect(() => {
    if (isLoading) return;
    let live = true;
    const ref = new URLSearchParams(location.search).get("ref");
    if (ref && /^[a-f0-9-]{36}$/.test(ref)) sessionStorage.setItem("studyai-ref",ref);
    const request = async (body?:object) => {
      try {
        const access = user ? await productRequest<Access>(user,"/api/product",body) :
          await AuthClient.request<Access>("/api/product?public",{cache:"no-store"});
        if (live) {setState({owner:user,access});if (user && access.invite) sessionStorage.removeItem("studyai-ref");}
      } catch { /* Estudo offline permanece disponível. */ }
    };
    const reward = (event:Event) => {
      const kind = (event as CustomEvent).detail?.action?.reward?.kind;
      if (user && kind && kind !== "minigame_round") void request({type:"study"});
    };
    const game = (event:Event) => { if (user) void request({type:"game",mode:(event as CustomEvent).detail.mode}); };
    const refresh = () => { if (document.visibilityState === "visible") void request(); };
    void request(user ? {type:"visit",ref:sessionStorage.getItem("studyai-ref")} : undefined);
    window.addEventListener("studyai:reward",reward);
    window.addEventListener("studyai:game-finish",game);
    document.addEventListener("visibilitychange",refresh);
    const timer = window.setInterval(refresh,120000);
    return () => {
      live=false;clearInterval(timer);
      window.removeEventListener("studyai:reward",reward);window.removeEventListener("studyai:game-finish",game);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[user,isLoading]);
  return <Product.Provider value={!isLoading && state && state.owner === user ? state.access : basic}>{children}</Product.Provider>;
}
