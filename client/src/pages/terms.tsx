import { PublicLayout } from "@/components/public-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * DRAFT terms of service (RC-10 Option 1 preparation).
 * Pending adult-administrator and legal review — operator identity is
 * a placeholder to be filled by the adult admin.
 */
export default function Terms() {
  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle as="h1">Terms of Service (Draft)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900">
              <strong>Draft — pending adult/legal review.</strong> Operator:
              [TO BE COMPLETED BY ADULT ADMINISTRATOR].
            </p>
            <section>
              <h2 className="font-semibold">Eligibility</h2>
              <p>
                Accounts are for people aged 13 or older. Anyone may use
                guest mode, which stores data only on their own device.
                Do not create an account with a false birth date. If we
                learn an account belongs to someone under 13, we may pause
                or delete it and its data, or seek parental consent, as
                directed by our adult administrator/legal review.
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Your account</h2>
              <p>
                Keep your password and sign-in links private. You are
                responsible for activity under your account. Habit names
                and descriptions are your content; please don't include
                private medical details or anyone else's personal
                information.
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Wellness, not medical care</h2>
              <p>
                The tracker and articles provide general wellness
                information only — not medical advice, diagnosis, or
                treatment. Talk to a qualified professional about health
                concerns.
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Free core</h2>
              <p>
                Habit tracking, custom habits, goals, streaks, insights,
                and articles are free. Any future paid features will be
                described before purchase and handled with adult
                authorization where required. [To be finalized if/when
                membership launches.]
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Changes</h2>
              <p>
                We may update these terms; material changes will be noted
                here with a new effective date. [Effective date, governing
                law, and contact to be completed in legal review.]
              </p>
            </section>
          </CardContent>
        </Card>
      </div>
    </PublicLayout>
  );
}
