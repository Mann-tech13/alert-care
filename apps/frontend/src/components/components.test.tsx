import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { Button } from "./ui/actions";
import { Input, Switch } from "./ui/forms";
import { ConfirmationDialog } from "./feedback/dialog";

afterEach(() => cleanup());
it("labels invalid fields and associates the validation feedback", () => {
  render(<Input label="Email" hint="Use your email address." error="Email is required." />);
  const field = screen.getByRole("textbox", { name: "Email" });
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const ids = field.getAttribute("aria-describedby")?.split(" ") ?? [];
  expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
    "Use your email address.",
    "Email is required.",
  ]);
  expect(screen.getByRole("alert").textContent).toBe("Email is required.");
});
it("prevents a busy or disabled button from submitting", async () => {
  const onClick = vi.fn();
  render(
    <>
      <Button loading onClick={onClick}>
        Save
      </Button>
      <Button disabled onClick={onClick}>
        Archive
      </Button>
    </>,
  );
  const user = userEvent.setup();
  const save = screen.getByRole("button", { name: /Save/ });
  await user.click(save);
  await user.click(screen.getByRole("button", { name: "Archive" }));
  expect(onClick).not.toHaveBeenCalled();
  expect(save.getAttribute("aria-busy")).toBe("true");
});
it("toggles a switch with Space", async () => {
  const user = userEvent.setup();
  render(<Switch label="Sound" />);
  await user.tab();
  await user.keyboard(" ");
  expect((screen.getByRole("switch", { name: "Sound" }) as HTMLInputElement).checked).toBe(true);
});
it("dismisses a confirmation on native cancel and restores focus", async () => {
  const dialog = HTMLDialogElement.prototype;
  Object.defineProperty(dialog, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(dialog, "close", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  function Example() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Remove</Button>
        <ConfirmationDialog
          open={open}
          title="Remove entry?"
          description="This is a preview."
          confirmLabel="Confirm"
          onClose={() => setOpen(false)}
          onConfirm={() => setOpen(false)}
        />
      </>
    );
  }
  try {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Remove" });
    await user.click(trigger);
    const modal = screen.getByRole("dialog", { name: "Remove entry?" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    expect(modal.getAttribute("aria-describedby")).toBeTruthy();
    fireEvent(modal, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  } finally {
    Reflect.deleteProperty(dialog, "showModal");
    Reflect.deleteProperty(dialog, "close");
  }
});
