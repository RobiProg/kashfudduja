import { redirect } from "next/navigation";
import { OtpLoginForm } from "@/components/OtpLoginForm";
import { getServerPageSession } from "@/modules/auth/server-session";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getServerPageSession();
  if (session) {
    redirect(session.user.role === "ADMIN" ? "/admin" : "/member");
  }

  return (
    <div className="py-6">
      <OtpLoginForm />
    </div>
  );
}
