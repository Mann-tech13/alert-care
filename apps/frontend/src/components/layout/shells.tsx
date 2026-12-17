import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  Bell,
  CalendarDays,
  ChevronDown,
  HeartHandshake,
  History,
  House,
  Settings,
  Users,
  UserRound,
} from "lucide-react";
import { config } from "../../lib/config";

const roleTabs = {
  Admin: [
    { label: "Home", id: "home", Icon: House },
    { label: "Schedule", id: "schedule", Icon: CalendarDays },
    { label: "Family", id: "family", Icon: Users },
    { label: "Settings", id: "settings", Icon: Settings },
  ],
  Parent: [
    { label: "Today", id: "today", Icon: CalendarDays },
    { label: "History", id: "history", Icon: History },
    { label: "Profile", id: "profile", Icon: UserRound },
  ],
  Caregiver: [
    { label: "Home", id: "home", Icon: House },
    { label: "Alerts", id: "alerts", Icon: Bell },
    { label: "Settings", id: "settings", Icon: Settings },
  ],
};
export type Role = keyof typeof roleTabs;

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-icon">
        <HeartHandshake aria-hidden="true" size={23} />
      </span>
      {config.appName}
    </span>
  );
}
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="public-layout">
      <header>
        <Brand />
      </header>
      <main id="main-content" className="public-content">
        {children}
      </main>
    </div>
  );
}
export function RoleLayout({
  role,
  workspace,
  roles,
  linkFor,
  children,
  switchers,
}: {
  role: Role;
  workspace: string;
  roles: readonly Role[];
  linkFor: (tab: string) => string;
  children: ReactNode;
  switchers?: ReactNode;
}) {
  const tabs = roleTabs[role];
  return (
    <div className={`role-layout role-${role.toLowerCase()}`}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="app-header">
        <Brand />
        {switchers ?? (
          <div className="context-labels">
            <span className="context-pill" title="Current workspace">
              {workspace}
              <ChevronDown aria-hidden="true" size={14} />
            </span>
            <span className="context-pill" title="Current role">
              {role}
              {roles.length > 1 && <ChevronDown aria-hidden="true" size={14} />}
            </span>
          </div>
        )}
        <NavLink
          className="button button-ghost icon-button"
          aria-label="Notifications"
          to={linkFor("alerts")}
        >
          <Bell aria-hidden="true" size={21} />
        </NavLink>
      </header>
      <nav className="role-nav" aria-label={role + " navigation"}>
        {tabs.map(({ label, id, Icon }) => (
          <NavLink key={id} to={linkFor(id)} end>
            <Icon size={22} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <main id="main-content" tabIndex={-1} className="role-content">
        {children}
      </main>
    </div>
  );
}
