import { PublicLayout } from "@/components/public-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * DRAFT privacy policy (RC-10 Option 1 preparation).
 * Pending adult-administrator and legal review — operator identity and
 * contact address are placeholders to be filled by the adult admin.
 * Do not treat as final or as a claim of legal compliance.
 */
export default function Privacy() {
  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle as="h1">Privacy Policy (Draft)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900">
              <strong>Draft — pending adult/legal review.</strong> Operator
              identity and privacy contact: [TO BE COMPLETED BY ADULT
              ADMINISTRATOR]. This draft does not claim legal compliance.
            </p>
            <section>
              <h2 className="font-semibold">Guest mode</h2>
              <p>
                Without an account, your nickname, habits, check-ins,
                settings, and saved/read articles are stored only in your
                browser on this device. They are not sent to our servers.
                Loading the site still involves our hosting provider
                (Cloudflare), which receives standard network information
                such as your IP address and browser type.
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Accounts (ages 13+)</h2>
              <p>
                Accounts are for people aged 13 or older. We check this
                with a birth month/year screen before account creation;
                the month and year you enter are not stored or sent
                anywhere. If you create an account, we store your email
                address, display name, sign-in provider details (Google or
                Microsoft, if you use them), your habit definitions and
                schedules, check-ins, and settings so they sync across
                your devices. Please don't put private medical details or
                other sensitive information in habit names or descriptions.
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Who processes data</h2>
              <p>
                Cloudflare hosts the website. Neon provides sign-in and the
                database (United States, us-east-1) and sends verification
                and sign-in emails. Google/Microsoft only if you choose
                them to sign in. We do not sell personal information, run
                ads, or use analytics/trackers.
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Retention and deletion</h2>
              <p>
                Guest data stays on your device until you delete it or
                clear browser site data. Account data is kept while your
                account exists. Resetting account history deletes habits
                and check-ins but keeps your account. To delete your
                account and its data, contact [PRIVACY CONTACT — TO BE
                COMPLETED]. Deleted data may remain in backups for a
                limited period before expiring. [Retention schedule to be
                finalized in legal review.]
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Your choices</h2>
              <p>
                You can export your habits as JSON/CSV from the Dashboard,
                delete individual habits, clear this device's copy, reset
                account history, or use guest mode with no account at all.
                Parents/guardians may contact [PRIVACY CONTACT] about a
                child's data.
              </p>
            </section>
            <section>
              <h2 className="font-semibold">Health note</h2>
              <p>
                Healthy Habits Tracker is a general wellness tool, not
                medical advice, diagnosis, or treatment.
              </p>
            </section>
          </CardContent>
        </Card>
      </div>
    </PublicLayout>
  );
}
