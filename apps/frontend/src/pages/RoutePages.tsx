import { Link } from "react-router-dom";
import { PublicLayout } from "../components/layout/shells";
import { PageHeader } from "../components/ui/display";

function BackLink() {
  return (
    <Link className="button button-secondary" to="/">
      Back to CareCircle
    </Link>
  );
}
export function SignIn() {
  return (
    <PublicLayout>
      <PageHeader
        title="Sign in"
        description="Account sign-in will be available in the next step."
      />
      <BackLink />
    </PublicLayout>
  );
}
export function RouteProblem({ missing = false }: { missing?: boolean }) {
  return (
    <PublicLayout>
      <PageHeader
        title={missing ? "Page not found" : "This page could not load"}
        description={
          missing
            ? "Check the address or return to CareCircle."
            : "Return to CareCircle and try again."
        }
      />
      <BackLink />
    </PublicLayout>
  );
}
