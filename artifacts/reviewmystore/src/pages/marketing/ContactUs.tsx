import { Building2, Mail, PhoneCall } from "lucide-react";
import { MarketingLayout } from "./layout";
import { usePageMeta } from "./use-page-meta";
import { CONTACT_META } from "./route-meta";

const companyAddress =
  "PLOT NO.- 129/1984, AT-MILLENIUM CITY, Khorda, Bhubaneswar, Orissa, India, 752101, Bhubaneswar, Odisha, PIN: 752101";

const contactMethods = [
  {
    icon: Mail,
    label: "Email",
    value: "nayak138@gmail.com",
    href: "mailto:nayak138@gmail.com",
    testId: "link-contact-email",
  },
  {
    icon: PhoneCall,
    label: "Telephone",
    value: "8260958168",
    href: "tel:+918260958168",
    testId: "link-contact-phone",
  },
];

export default function ContactUs() {
  usePageMeta(CONTACT_META.title, CONTACT_META.description, "/contactus");

  return (
    <MarketingLayout>
      <section className="relative overflow-hidden bg-background py-16 sm:py-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -top-28 h-96 w-96 rounded-full bg-primary/10 blur-3xl"
        />
        <div className="relative mx-auto max-w-[80rem] px-5 sm:px-8 lg:px-10">
          <div className="max-w-3xl">
            <p className="inline-flex rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              Contact us
            </p>
            <h1 className="mt-6 text-4xl font-bold tracking-tight text-foreground sm:text-5xl md:text-6xl">
              We’re here to help.
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">
              Get in touch with the team behind 5-Star.AI using the contact
              details below.
            </p>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-8">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              {contactMethods.map(({ icon: Icon, label, value, href, testId }) => (
                <a
                  key={label}
                  href={href}
                  data-testid={testId}
                  className="group flex min-h-32 items-start gap-4 rounded-3xl border border-border bg-card p-6 shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/[0.03]"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-muted-foreground">
                      {label}
                    </span>
                    <span className="mt-2 block break-all text-lg font-semibold text-foreground group-hover:text-primary">
                      {value}
                    </span>
                  </span>
                </a>
              ))}
            </div>

            <section
              aria-labelledby="company-details-title"
              className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2
                  id="company-details-title"
                  className="text-xl font-semibold tracking-tight text-foreground"
                >
                  Company details
                </h2>
              </div>

              <dl className="mt-6 divide-y divide-border">
                <div className="py-5 first:pt-0">
                  <dt className="text-sm font-medium text-muted-foreground">
                    Merchant legal entity name
                  </dt>
                  <dd className="mt-2 text-base font-semibold text-foreground">
                    ODICHAT AI LAB PRIVATE LIMITED
                  </dd>
                </div>
                <div className="py-5">
                  <dt className="text-sm font-medium text-muted-foreground">
                    Registered address
                  </dt>
                  <dd className="mt-2">
                    <address className="not-italic leading-relaxed text-foreground">
                      {companyAddress}
                    </address>
                  </dd>
                </div>
                <div className="py-5 last:pb-0">
                  <dt className="text-sm font-medium text-muted-foreground">
                    Operational address
                  </dt>
                  <dd className="mt-2">
                    <address className="not-italic leading-relaxed text-foreground">
                      {companyAddress}
                    </address>
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          <p className="mt-8 text-xs text-muted-foreground">
            Contact information last updated{" "}
            <time dateTime="2024-01-26T01:12:47">26-01-2024 01:12:47</time>
          </p>
        </div>
      </section>
    </MarketingLayout>
  );
}