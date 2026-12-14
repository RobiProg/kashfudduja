import { MembershipApplicationForm } from "@/components/MembershipApplicationForm";

export default function MembershipApplicationPage() {
  return (
    <section className="mx-auto max-w-3xl rounded-xl border border-[var(--kwoms-border)] bg-[var(--kwoms-surface)] p-6 shadow-xs sm:p-8">
      <h1 className="text-2xl font-semibold">Membership Application</h1>
      <p className="mt-2 text-sm leading-6 text-[var(--kwoms-text-muted)]">
        Submit your details for administrator review. An existing phone number cannot submit a
        duplicate application.
      </p>
      <div className="mt-6">
        <MembershipApplicationForm />
      </div>
    </section>
  );
}
