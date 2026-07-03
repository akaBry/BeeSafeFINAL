import { render, screen } from "@testing-library/react";
import LandingPage from "./page";

describe("LandingPage", () => {
  test("renders core hero and action links", () => {
    render(<LandingPage />);

    expect(
      screen.getByRole("heading", {
        name: /keep every patient/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: /sign in to beesafe/i }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: /register as facility admin/i }),
    ).toBeInTheDocument();
  });
});

