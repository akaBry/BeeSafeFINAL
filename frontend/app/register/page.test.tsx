import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import RegisterPage from "./page";

const pushMock = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

describe("RegisterPage", () => {
  beforeEach(() => {
    pushMock.mockReset();
    // register page loads facility options on mount
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ facilities: [] }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("renders core registration UI", () => {
    render(<RegisterPage />);

    expect(
      screen.getByRole("heading", { name: /create account/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create account/i }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/example rehab center/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/license id/i)).toBeInTheDocument();
  });

  test("shows validation error when required fields are missing", async () => {
    render(<RegisterPage />);

    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByText(/facility name is required\./i)).toBeInTheDocument();
    });
  });
});
