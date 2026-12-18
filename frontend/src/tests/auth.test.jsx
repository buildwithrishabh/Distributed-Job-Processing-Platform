import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthScreen } from "../components/AuthScreen";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    login: vi.fn(),
    register: vi.fn(),
  },
}));

describe("Frontend: AuthScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should validate email and password before calling api.login", async () => {
    const user = userEvent.setup();
    render(<AuthScreen onLogin={vi.fn()} notify={vi.fn()} initialMode="login" />);

    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(screen.getByText(/email address is required/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    expect(api.login).not.toHaveBeenCalled();
  });

  it("should submit valid login credentials and invoke onLogin", async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn();
    api.login.mockResolvedValueOnce({
      user: { id: "u1", name: "Alice", email: "alice@example.com" },
    });

    render(<AuthScreen onLogin={onLogin} notify={vi.fn()} initialMode="login" />);

    await user.type(screen.getByLabelText(/email address/i), "alice@example.com");
    await user.type(screen.getByLabelText(/^password$/i), "password123");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(api.login).toHaveBeenCalledWith("alice@example.com", "password123");
      expect(onLogin).toHaveBeenCalledWith({
        id: "u1",
        name: "Alice",
        email: "alice@example.com",
      });
    });
  });

  it("should show API error message when login fails", async () => {
    const user = userEvent.setup();
    api.login.mockRejectedValueOnce(new Error("Invalid credentials"));

    render(<AuthScreen onLogin={vi.fn()} notify={vi.fn()} initialMode="login" />);

    await user.type(screen.getByLabelText(/email address/i), "alice@example.com");
    await user.type(screen.getByLabelText(/^password$/i), "wrongpass");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByText("Invalid credentials")).toBeInTheDocument();
  });

  it("should register a new user and switch to login mode with confirmation", async () => {
    const user = userEvent.setup();
    api.register.mockResolvedValueOnce({ message: "User registered successfully" });

    render(<AuthScreen onLogin={vi.fn()} notify={vi.fn()} initialMode="register" />);

    await user.type(screen.getByLabelText(/full name/i), "Alice");
    await user.type(screen.getByLabelText(/email address/i), "alice@example.com");
    await user.type(screen.getByLabelText(/^password$/i), "password123");
    await user.click(screen.getByRole("button", { name: /^create account$/i }));

    await waitFor(() => {
      expect(api.register).toHaveBeenCalledWith("Alice", "alice@example.com", "password123");
    });
    expect(await screen.findByText(/account created/i)).toBeInTheDocument();
  });
});
