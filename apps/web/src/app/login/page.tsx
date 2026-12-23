import { Divider } from "@astryxdesign/core/Divider";
import { AuthFrame } from "@/components/AuthFrame";
import { DemoButton } from "@/components/DemoButton";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Log in · Genie" };

export default function LoginPage() {
  return (
    <AuthFrame
      title="Log in"
      subtitle="Pick up your cart and orders where you left them."
    >
      <LoginForm />
      <Divider label="or" />
      <DemoButton size="md" />
    </AuthFrame>
  );
}
