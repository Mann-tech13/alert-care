import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { NavLink, useLocation } from "react-router-dom";
import { ArrowRight, Bell, CalendarDays, Clock3 } from "lucide-react";
import { Brand, RoleLayout } from "../components/layout/shells";
import type { Role } from "../components/layout/shells";
import { Button, IconButton } from "../components/ui/actions";
import { Input, Textarea, Select, Checkbox, RadioGroup, Switch } from "../components/ui/forms";
import { Avatar, Badge, Card, PageHeader, StatusIndicator } from "../components/ui/display";
import type { Tone } from "../components/ui/display";
import {
  Alert,
  EmptyState,
  ErrorState,
  Skeleton,
  Spinner,
  Toast,
} from "../components/feedback/states";
import { ConfirmationDialog } from "../components/feedback/dialog";
import "./showcase.css";

const base = "/__dev/design-system";
const roles = ["Admin", "Parent", "Caregiver"] as const;
const colors = [
  ["Indigo", "primary"],
  ["Canvas", "canvas"],
  ["Surface", "surface"],
  ["Ink", "text"],
  ["Teal", "success"],
  ["Amber", "warning"],
  ["Red", "error"],
  ["Blue", "info"],
] as const;
const states: { label: string; tone: Tone }[] = [
  { label: "Taken", tone: "success" },
  { label: "Due now", tone: "warning" },
  { label: "Unavailable", tone: "error" },
  { label: "Upcoming", tone: "info" },
  { label: "No response requested", tone: "neutral" },
];
const emailSchema = z.email("Enter a valid email address.");

function PreviewLinks() {
  return (
    <nav className="preview-tabs" aria-label="Design previews">
      <NavLink end to={base}>
        Components
      </NavLink>
      {roles.map((role) => (
        <NavLink key={role} to={base + "/" + role.toLowerCase()}>
          {role} layout
        </NavLink>
      ))}
    </nav>
  );
}

function FormSample() {
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<{ email: string }>();
  const [choice, setChoice] = useState("today");
  const [saved, setSaved] = useState(false);
  return (
    <form
      noValidate
      className="stack"
      onSubmit={handleSubmit(({ email }) => {
        const result = emailSchema.safeParse(email);
        if (!result.success) {
          setSaved(false);
          setError("email", { message: result.error.issues[0].message }, { shouldFocus: true });
          return;
        }
        clearErrors("email");
        setSaved(true);
      })}
    >
      <Input
        label="Email address"
        type="email"
        placeholder="family@example.com"
        hint="Only used in this preview."
        error={errors.email?.message}
        {...register("email")}
      />
      <Textarea label="Note" rows={2} placeholder="Add a note" />
      <Select label="Reminder style" defaultValue="gentle">
        <option value="gentle">Gentle reminder</option>
        <option value="response">Confirmation requested</option>
      </Select>
      <div className="sample-form-options">
        <RadioGroup
          name="period"
          legend="Show"
          options={[
            { label: "Today", value: "today" },
            { label: "Upcoming", value: "upcoming" },
          ]}
          value={choice}
          onChange={setChoice}
        />
        <div>
          <Checkbox label="Include history" defaultChecked />
          <Switch label="Sound" defaultChecked />
        </div>
      </div>
      <Button type="submit" variant="secondary">
        Validate sample
      </Button>
      {saved && <Alert title="Sample validated" tone="success" />}
    </form>
  );
}

function Components() {
  const [dialog, setDialog] = useState(false);
  const [toast, setToast] = useState(false);
  return (
    <div className="showcase">
      <header className="showcase-header">
        <Brand />
        <PreviewLinks />
      </header>
      <main className="showcase-main">
        <div className="showcase-intro">
          <PageHeader
            title="CareCircle design system"
            description="Controls, feedback, and responsive layouts for CareCircle."
          />
          <NavLink className="button button-primary" to={base + "/parent"}>
            Preview Parent layout <ArrowRight aria-hidden="true" size={18} />
          </NavLink>
        </div>
        <section className="showcase-section">
          <h2>Color and typography</h2>
          <div className="foundation-grid">
            <Card>
              <h3>Palette</h3>
              <div className="swatches">
                {colors.map(([label, token]) => (
                  <div key={token}>
                    <span className="swatch" style={{ backgroundColor: `var(--${token})` }} />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="type-card">
              <h3>Inter</h3>
              <p className="type-display">A little reminder.</p>
              <p className="type-headline">Care for your circle</p>
              <p>Comfortable body text and clear status labels.</p>
            </Card>
          </div>
        </section>
        <section className="showcase-section">
          <h2>Components</h2>
          <div className="component-grid">
            <Card>
              <h3>Actions and status</h3>
              <div className="cluster sample-buttons">
                <Button>Primary action</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="soft">Soft action</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="danger">Destructive</Button>
                <Button disabled>Disabled</Button>
                <Button loading>Saving</Button>
                <IconButton
                  label="Preview notification"
                  variant="secondary"
                  onClick={() => setToast(true)}
                >
                  <Bell size={20} />
                </IconButton>
              </div>
              <div className="cluster status-samples">
                {states.map((state) => (
                  <StatusIndicator key={state.label} {...state} />
                ))}
              </div>
            </Card>
            <Card>
              <h3>Form controls</h3>
              <FormSample />
            </Card>
            <Card>
              <h3>Feedback</h3>
              <div className="stack">
                <Alert title="Preferences updated" tone="success" />
                <Alert title="Check your connection" tone="error" />
                <Spinner />
                <Skeleton />
                <div className="cluster">
                  <Button variant="secondary" onClick={() => setDialog(true)}>
                    Open dialog
                  </Button>
                  <Button variant="soft" onClick={() => setToast(true)}>
                    Show toast
                  </Button>
                </div>
              </div>
            </Card>
            <div className="stack">
              <EmptyState
                title="No reminders yet"
                description="Scheduled reminders will appear here."
              />
              <ErrorState description="Try again when your connection is available." />
            </div>
          </div>
        </section>
      </main>
      {toast && <Toast message="This is a preview message." onDismiss={() => setToast(false)} />}
      <ConfirmationDialog
        open={dialog}
        title="Remove this example?"
        description="This action only affects the preview."
        confirmLabel="Remove example"
        onClose={() => setDialog(false)}
        onConfirm={() => {
          setDialog(false);
          setToast(true);
        }}
      />
    </div>
  );
}

function LayoutPreview({ role, tab }: { role: Role; tab?: string }) {
  const linkFor = (id: string) => base + "/" + role.toLowerCase() + "/" + id;
  const defaultTab = role === "Parent" ? "today" : "home";
  const active = tab ?? defaultTab;
  return (
    <RoleLayout
      role={role}
      workspace="Sample family"
      roles={roles}
      linkFor={(id) => (id === defaultTab ? base + "/" + role.toLowerCase() : linkFor(id))}
    >
      <PreviewLinks />
      <PageHeader
        title={
          active === defaultTab
            ? role === "Parent"
              ? "Today"
              : role === "Admin"
                ? "Family overview"
                : "People you support"
            : active[0].toUpperCase() + active.slice(1)
        }
        description="Example content for layout verification."
      />
      {active === defaultTab ? (
        <div className="preview-content">
          <Card className="preview-summary">
            <span className="summary-icon">
              <CalendarDays size={25} aria-hidden="true" />
            </span>
            <div>
              <h2>{role === "Parent" ? "Your reminders" : "Reminders today"}</h2>
              <p>One upcoming reminder</p>
            </div>
            <Badge tone="info">Today</Badge>
          </Card>
          <Card className="preview-item">
            <div className="cluster">
              <Avatar name="Sample Parent" />
              <div>
                <h3>{role === "Parent" ? "Morning reminder" : "Sample Parent"}</h3>
                <p>
                  <Clock3 size={16} aria-hidden="true" /> 9:00 AM
                </p>
              </div>
            </div>
            <StatusIndicator label="Upcoming" tone="info" />
          </Card>
          <EmptyState
            title="No items need attention"
            description="Updates will appear here when they need your attention."
          />
        </div>
      ) : (
        <EmptyState
          title="Layout preview"
          description="This area is reserved for an approved feature."
        />
      )}
    </RoleLayout>
  );
}

export default function Showcase() {
  const location = useLocation();
  const [segment, tab] = location.pathname.slice(base.length).split("/").filter(Boolean);
  const role = roles.find((value) => value.toLowerCase() === segment);
  return role ? <LayoutPreview role={role} tab={tab} /> : <Components />;
}
