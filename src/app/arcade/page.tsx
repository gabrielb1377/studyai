import type {Metadata} from "next";
import {Arcade} from "@/features/arcade/Arcade";

export const metadata: Metadata = {title:"Arcade de revisão"};
export default function Page() {return <Arcade />;}
