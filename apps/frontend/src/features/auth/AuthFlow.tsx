import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Mail } from "lucide-react";
import { PublicLayout } from "../../components/layout/shells";
import { PageHeader } from "../../components/ui/display";
import { Button } from "../../components/ui/actions";
import { Input } from "../../components/ui/forms";
import { Alert } from "../../components/feedback/states";
import { codeSchema, emailSchema, statusIs } from "./api";
import { useAuth } from "./context";
import { AuthFeedback } from "./feedback";
import { retryDeadline } from "./errors";
import { safeReturnTo } from "./navigation";

export default function AuthFlow() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const next = safeReturnTo((location.state as { returnTo?: unknown } | null)?.returnTo);
  const verifying = location.pathname === "/sign-in/verify";
  const email = useForm<{ email: string }>({
    defaultValues: { email: auth.challenge?.email ?? "" },
  });
  const otp = useForm<{ code: string }>({ defaultValues: { code: "" } });
  const [requestUntil, setRequestUntil] = useState(0);
  const [verifyUntil, setVerifyUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const action = useRef(false);
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [verifying]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const cooldown = Math.max(
    0,
    Math.ceil((Math.max(requestUntil, (auth.challenge?.issuedAt ?? 0) + 60_000) - now) / 1000),
  );
  const verifyWait = Math.max(0, Math.ceil((verifyUntil - now) / 1000));
  const remaining = auth.challenge
    ? Math.max(0, Math.ceil((auth.challenge.issuedAt + 300_000 - now) / 1000))
    : 0;

  async function request(value: string) {
    if (action.current || cooldown) return;
    action.current = true;
    setBusy(true);
    setError(null);
    try {
      await auth.requestCode(value);
      otp.reset({ code: "" });
      setNow(Date.now());
      await navigate("/sign-in/verify", { state: { returnTo: next }, replace: verifying });
    } catch (error) {
      setRequestUntil((previous) => Math.max(previous, retryDeadline(error)));
      setError(error);
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  async function verify(code: string) {
    if (action.current || verifyWait) return;
    action.current = true;
    setBusy(true);
    setError(null);
    try {
      await auth.verifyCode(code);
    } catch (error) {
      setVerifyUntil((previous) => Math.max(previous, retryDeadline(error)));
      if (statusIs(error, 401))
        otp.setError(
          "code",
          { message: "That code is invalid or expired. Check it or request a new code." },
          { shouldFocus: true },
        );
      else setError(error);
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  if (auth.state.status === "authenticated") return <Navigate replace to={next} />;
  if (verifying && !auth.challenge)
    return <Navigate replace to="/sign-in" state={{ returnTo: next }} />;
  const challenge = auth.challenge;
  return (
    <PublicLayout>
      <div className="auth-flow">
        <span className="summary-icon">
          <Mail size={24} aria-hidden="true" />
        </span>
        <div tabIndex={-1} ref={heading}>
          <PageHeader
            title={verifying ? "Check your email" : "Sign in"}
            description={
              verifying
                ? "Enter the six-digit code from your email."
                : "Enter your email address to get a sign-in code."
            }
          />
        </div>
        {auth.state.status === "unauthenticated" && auth.state.expired && (
          <Alert title="Your session ended">Sign in again to continue.</Alert>
        )}
        {error !== null && (
          <AuthFeedback
            error={error}
            fallback={
              verifying
                ? "The code could not be submitted. Try again."
                : "CareCircle could not request a code. Try again."
            }
          />
        )}
        {verifying && challenge ? (
          <form
            className="stack"
            noValidate
            onSubmit={otp.handleSubmit((values) => {
              const parsed = codeSchema.safeParse(values.code);
              if (!parsed.success) {
                otp.setError(
                  "code",
                  { message: parsed.error.issues[0].message },
                  { shouldFocus: true },
                );
                return;
              }
              return verify(parsed.data);
            })}
          >
            <p className="auth-email">{challenge.email}</p>
            <Input
              label="Six-digit code"
              id="carecircle-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              error={otp.formState.errors.code?.message}
              {...otp.register("code", {
                onChange: (event) => {
                  const digits = event.target.value.replace(/[^0-9]/g, "").slice(0, 6);
                  otp.setValue("code", digits);
                },
              })}
              onPaste={(event) => {
                const digits = event.clipboardData.getData("text").trim().replace(/[\s-]/g, "");
                if (/^[0-9]{6}$/.test(digits)) {
                  event.preventDefault();
                  otp.setValue("code", digits);
                  otp.clearErrors("code");
                }
              }}
            />
            {remaining === 0 ? (
              <Alert title="This code may have expired">
                Request a new code if verification fails.
              </Alert>
            ) : (
              <p className="auth-timer">
                Code expires in {Math.floor(remaining / 60)}:
                {String(remaining % 60).padStart(2, "0")}
              </p>
            )}
            <Button type="submit" loading={busy && action.current} disabled={verifyWait > 0}>
              Verify and continue <ArrowRight aria-hidden="true" size={18} />
            </Button>
            {verifyWait > 0 && <p className="auth-timer">Try verifying again in {verifyWait}s.</p>}
            <div className="cluster auth-actions">
              <Button
                variant="secondary"
                disabled={busy || cooldown > 0}
                onClick={() => void request(challenge.email)}
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </Button>
              <Link
                className="button button-ghost"
                to="/sign-in"
                state={{ returnTo: next }}
                onClick={(event) => {
                  if (action.current) {
                    event.preventDefault();
                    return;
                  }
                  email.reset({ email: challenge.email });
                  auth.clearChallenge();
                  otp.reset();
                  setError(null);
                }}
              >
                Change email
              </Link>
            </div>
          </form>
        ) : (
          <form
            className="stack"
            noValidate
            onSubmit={email.handleSubmit((values) => {
              const parsed = emailSchema.safeParse(values.email);
              if (!parsed.success) {
                email.setError(
                  "email",
                  { message: parsed.error.issues[0].message },
                  { shouldFocus: true },
                );
                return;
              }
              return request(parsed.data);
            })}
          >
            <Input
              label="Email address"
              id="carecircle-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              error={email.formState.errors.email?.message}
              {...email.register("email")}
            />
            <Button type="submit" loading={busy} disabled={cooldown > 0}>
              Send verification code <ArrowRight aria-hidden="true" size={18} />
            </Button>
            {cooldown > 0 && <p className="auth-timer">Request another code in {cooldown}s.</p>}
            <Link className="button button-ghost" to="/">
              Back to CareCircle
            </Link>
          </form>
        )}
      </div>
    </PublicLayout>
  );
}
