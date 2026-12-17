import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "@/i18n";
import { Button } from "./Button";
import { Combobox } from "./Combobox";
import { Checkbox, Radio, Switch } from "./Checkbox";
import { DateRangePicker } from "./DateRangePicker";
import { DataTable } from "./DataTable";
import { formatDateTime } from "@/lib/format";

describe("Aurora Primitives", () => {
  it("renders Button variants and handles click", () => {
    const onClick = vi.fn();
    render(<Button variant="primary" onClick={onClick}>Deploy</Button>);
    const btn = screen.getByRole("button", { name: "Deploy" });
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("opens custom Combobox and selects option without native select", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Combobox
        value="prod"
        onChange={onChange}
        options={[
          { value: "prod", label: "prod" },
          { value: "staging", label: "staging" }
        ]}
      />
    );
    expect(container.querySelector("select")).toBeNull();
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: "staging" }));
    expect(onChange).toHaveBeenCalledWith("staging");
  });

  it("renders unified Checkbox, Radio, and Switch", () => {
    const onSwitch = vi.fn();
    render(
      <div>
        <Checkbox aria-label="chk" defaultChecked />
        <Radio aria-label="rad" name="r" defaultChecked />
        <Switch checked={true} onCheckedChange={onSwitch} label="sw" />
      </div>
    );
    expect(screen.getByLabelText("chk")).toHaveClass("v-check");
    expect(screen.getByLabelText("rad")).toHaveClass("v-radio");
    fireEvent.click(screen.getByRole("switch", { name: "sw" }));
    expect(onSwitch).toHaveBeenCalledWith(false);
  });

  it("opens DateRangePicker popover without native date input", () => {
    const onChange = vi.fn();
    const { container } = render(<DateRangePicker from="2026-11-19" to="2026-11-19" onChange={onChange} />);
    expect(container.querySelector('input[type="date"]')).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renders split DataTable with head and body wrappers", () => {
    const { container } = render(
      <DataTable
        rows={[{ id: "1", name: "api-gateway" }]}
        rowKey={(r) => r.id}
        columns={[{ key: "name", label: "Name", render: (r) => r.name }]}
      />
    );
    expect(container.querySelector(".v-table-head-wrap")).toBeInTheDocument();
    expect(container.querySelector(".v-table-body-wrap")).toBeInTheDocument();
    expect(screen.getByText("api-gateway")).toBeInTheDocument();
  });

  it("formats dates in local time according to locale (vi dd/MM/yyyy HH:mm, en Nov 19, 2026 HH:mm)", () => {
    const localSample = new Date(2026, 10, 19, 19, 26, 0);
    expect(formatDateTime(localSample, "vi")).toBe("19/11/2026 19:26");
    expect(formatDateTime(localSample, "en")).toBe("Nov 19, 2026 19:26");

    const utcInput = "2026-11-19T19:26:00Z";
    const parsed = new Date(utcInput);
    const pad = (n: number) => String(n).padStart(2, "0");
    expect(formatDateTime(utcInput, "vi")).toBe(
      `${pad(parsed.getDate())}/${pad(parsed.getMonth() + 1)}/${parsed.getFullYear()} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`
    );
  });
});
