import { pageMetadata } from "@/lib/site";
import Guide from "./Guide";

export const metadata = pageMetadata("/guide");

export default function GuidePage() {
  return <Guide />;
}
