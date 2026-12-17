import { Link } from "react-router-dom";
import { PublicLayout } from "../components/layout/shells";
import { PageHeader } from "../components/ui/display";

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
      <Link to="/" className="button button-secondary">
        Back to CareCircle
      </Link>
    </PublicLayout>
  );
}
