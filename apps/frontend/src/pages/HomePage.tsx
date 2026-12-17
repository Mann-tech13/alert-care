import { useQuery } from "@tanstack/react-query";
import { ArrowRight, HeartHandshake, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { keys } from "../app/query";
import { PublicLayout } from "../components/layout/shells";
import { StatusIndicator } from "../components/ui/display";
import { Button } from "../components/ui/actions";
import { getBackendHealth } from "../services/health.service";

export default function HomePage() {
  const health = useQuery({
    queryKey: keys.public("health"),
    queryFn: ({ signal }) => getBackendHealth(signal),
  });
  return (
    <PublicLayout>
      <div className="welcome-illustration" aria-hidden="true">
        <HeartHandshake size={56} />
      </div>
      <div className="welcome-copy">
        <h1>
          A little reminder.
          <br />A lot of care.
        </h1>
        <p>Coordinate medication reminders and stay connected with your family.</p>
      </div>
      <Link className="button button-primary full-width" to="/sign-in">
        Get started <ArrowRight size={20} aria-hidden="true" />
      </Link>
      <Link className="button button-secondary full-width" to="/invitations/accept">
        I have an invitation
      </Link>
      <div className="connection" aria-live="polite">
        <ShieldCheck size={18} aria-hidden="true" />
        <StatusIndicator
          label={
            health.isPending
              ? "Checking connection"
              : health.isError
                ? "Backend unavailable"
                : "Backend connected"
          }
          tone={health.isPending ? "info" : health.isError ? "error" : "success"}
        />
        {health.isError && (
          <Button variant="ghost" onClick={() => void health.refetch()} loading={health.isFetching}>
            Retry
          </Button>
        )}
      </div>
    </PublicLayout>
  );
}
