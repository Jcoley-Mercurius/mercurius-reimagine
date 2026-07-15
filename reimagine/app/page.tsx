import { ReimagineWorkspace } from "@/components/reimagine-workspace";
import { isAuthenticationConfigured } from "@/lib/auth/identity";

export default function Home() {
  return <ReimagineWorkspace authenticationEnabled={isAuthenticationConfigured()} />;
}
