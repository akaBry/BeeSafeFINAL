import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import LoginPage from "./page";

const pushMock = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

describe("LoginPage", () => {
  beforeEach(() => {
    pushMock.mockReset();
    window.history.pushState({}, "", "/login");
  });

  test("renders login form and helper links", () => {
    const { container } = render(<LoginPage />);

    expect(
      screen.getByRole("heading", { name: /sign in/i }),
    ).toBeInTheDocument();
    expect(container.querySelector('input[type="email"]')).toBeInTheDocument();
    expect(
      container.querySelector('input[type="password"], input[type="text"]'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /sign in/i }),
    ).toBeInTheDocument();
  });

  test("shows success message when verified flag is present", async () => {
    window.history.pushState({}, "", "/login?verified=1");
    render(<LoginPage />);

    expect(
      await screen.findByText(/email verified\. you can sign in now\./i),
    ).toBeInTheDocument();
  });

  test("shows validation message when forgot password is clicked without email", async () => {
    render(<LoginPage />);

    fireEvent.click(screen.getByRole("button", { name: /forgot password\?/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/please enter your account email first\./i),
      ).toBeInTheDocument();
    });
  });
});
