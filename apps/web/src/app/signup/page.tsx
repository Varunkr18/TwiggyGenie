import { AuthFrame } from "@/components/AuthFrame";
import { SignupForm } from "./SignupForm";

export const metadata = { title: "Sign up · Genie" };

export default function SignupPage() {
  return (
    <AuthFrame
      title="Create your account"
      subtitle="Genie uses this to keep every order safe for you."
      maxWidth={560}
    >
      <SignupForm />
    </AuthFrame>
  );
}
