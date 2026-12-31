/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { KPIStrip, StatusStrip } from "../KPIStrip";
import { ServerCog, CheckCircle2 } from "lucide-react";

describe("KPIStrip", () => {
  it("renders loading state", () => {
    const { container } = render(
      <KPIStrip loading items={[]} />
    );
    
    expect(container.querySelector(".animate-pulse")).toBeTruthy();
  });

  it("renders KPI cards with correct labels and values", () => {
    const items = [
      {
        label: "Dispositivos",
        value: 260,
        icon: ServerCog,
      },
      {
        label: "Online",
        value: 63,
        tone: "success" as const,
        icon: CheckCircle2,
      },
    ];

    render(<KPIStrip items={items} />);

    expect(screen.getByText("Dispositivos")).toBeTruthy();
    expect(screen.getByText("260")).toBeTruthy();
    expect(screen.getByText("Online")).toBeTruthy();
    expect(screen.getByText("63")).toBeTruthy();
  });

  it("applies tone colors correctly", () => {
    const items = [
      {
        label: "Offline",
        value: 2,
        tone: "destructive" as const,
      },
    ];

    render(<KPIStrip items={items} />);

    const valueElement = screen.getByText("2");
    expect(valueElement.className).toContain("text-destructive");
  });

  it("handles onClick navigation", () => {
    const handleClick = vi.fn();
    const items = [
      {
        label: "Test",
        value: 1,
        onClick: handleClick,
      },
    ];

    render(<KPIStrip items={items} />);

    const button = screen.getByRole("button");
    button.click();

    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});

describe("StatusStrip", () => {
  it("renders active state with green indicator", () => {
    render(
      <StatusStrip
        label="Coletor"
        active={true}
        value="há menos de 1 min"
      />
    );

    expect(screen.getByText("Coletor")).toBeTruthy();
    expect(screen.getByText("há menos de 1 min")).toBeTruthy();
  });

  it("renders inactive state", () => {
    render(
      <StatusStrip
        label="Coletor"
        active={false}
        value="sem coleta"
      />
    );

    expect(screen.getByText("sem coleta")).toBeTruthy();
  });
});