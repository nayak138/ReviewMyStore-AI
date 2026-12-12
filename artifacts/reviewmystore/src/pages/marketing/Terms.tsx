import { LegalPage } from "./LegalPage";
import { TERMS_META } from "./route-meta";

const sections = [
  {
    title: "Agreement to these terms",
    body: (
      <p>
        These Terms of Service ("Terms") govern your access to and use of the 5-STAR.AI
        platform, website, and related services (the "Service"), operated by ODICHAT AI LAB
        PVT LTD under the 5-STAR.AI brand ("5-STAR.AI", "we", "us", or "our"). These
        Terms, together with our Privacy Policy and any service-specific terms, form the agreement
        between us and you. By creating an account, using the Service, or starting a paid
        transaction, you confirm that you have read and accepted these Terms and the Privacy
        Policy. If you are using the Service on behalf of a business, you represent that you have
        authority to bind that business.
      </p>
    ),
  },
  {
    title: "The service",
    body: (
      <p>
        5-STAR.AI helps businesses invite their customers to leave Google reviews using QR
        codes, shareable links, and AI-assisted review drafting. AI-generated drafts are suggestions that
        customers can edit or discard; posting is always the customer's decision. We do not
        guarantee any particular number of reviews, star rating, or search-ranking outcome.
      </p>
    ),
  },
  {
    title: "Accounts and eligibility",
    body: (
      <>
        <p>
          You must be at least 18 years old and capable of forming a binding contract to create an
          account. You are responsible for maintaining the confidentiality of your account
          credentials and for all activity that occurs under your account.
        </p>
        <p>
          You agree to provide accurate information about yourself and your business and to keep it
          true, accurate, and complete during and after registration. You are responsible for all
          activity carried out through your registered account.
        </p>
      </>
    ),
  },
  {
    title: "Acceptable use",
    body: (
      <>
        <p>You agree not to use the Service to:</p>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            Solicit, generate, or post fake, misleading, or incentivized reviews, or reviews from
            people who are not genuine customers;
          </li>
          <li>
            Violate Google's review policies or the terms of any third-party platform where reviews
            are posted;
          </li>
          <li>Harass, deceive, or discriminate against customers based on expected review sentiment;</li>
          <li>Interfere with, disrupt, or attempt to gain unauthorized access to the Service;</li>
          <li>
            Use the website or Service for an unlawful purpose or violate any applicable law or
            regulation, including consumer-protection laws.
          </li>
        </ul>
        <p>
          We may suspend or terminate accounts that violate these rules. You are solely responsible
          for how you use review content collected through the Service. Unauthorized use of the
          website or Service may also result in action under these Terms or applicable law.
        </p>
      </>
    ),
  },
  {
    title: "Third-party platforms",
    body: (
      <p>
        The Service interacts with third-party platforms such as Google. Those platforms have their
        own terms and policies, and your use of them is governed by those terms. We are not
        responsible for the actions of third-party platforms, including the removal or moderation of
        reviews. Links to third-party websites are provided for convenience; when you follow them,
        the third party's terms, privacy policy, and other policies apply.
      </p>
    ),
  },
  {
    title: "AI-generated content",
    body: (
      <p>
        Review drafts are produced by AI models and may contain inaccuracies. Drafts are provided
        as-is for the customer to review and edit. The person posting a review is responsible for
        its final content, and businesses are responsible for ensuring their use of AI-assisted
        drafting complies with applicable law and platform policies.
      </p>
    ),
  },
  {
    title: "Fees and billing",
    body: (
      <>
        <p>
          Business plans are offered monthly or annually at the prices shown in the Pricing
          section. The Reviews + Feedback plan is ₹500 or $6 per business per month, or ₹6,000
          or $72 per business per year. The All Features plan is ₹1,000 or $12 per business per
          month, or ₹12,000 or $144 per business per year. All displayed prices include
          applicable taxes.
        </p>
        <p>
          The first 50 annual business customers receive 50% off the first annual term: ₹3,000
          or $36 for Reviews + Feedback, or ₹6,000 or $72 for All Features. The standard
          annual price applies at renewal. The agency base plan is ₹15,000 or $180 per month
          for up to 100 businesses. Contact us for social media scheduling or services beyond
          the listed agency base.
        </p>
        <p>
          The 7-day trial is free, does not automatically convert to a paid plan, and does not
          trigger a charge. Paid service begins only after you choose a plan or accept a
          written offer. Cancellation and refund terms are described in your accepted plan or
          offer and the Refunds section below. You may cancel by emailing{" "}
          <a href="mailto:hello@5-star.ai" className="text-primary hover:underline">
            hello@5-star.ai
          </a>
          . We may change pricing with reasonable advance notice.
        </p>
      </>
    ),
  },
  {
    title: "One-time QR products",
    body: (
      <>
        <p>
          The separate offer at /product-offer is not an agency subscription. The Google
          Reviews QR PDF costs ₹999, with no shipping charge. The NFC Standee is listed at
          ₹1,999 with free shipping and includes the QR PDF. An eligible ₹200 Razorpay offer
          reduces the standee checkout price to ₹1,799. No additional tax is added at checkout;
          this does not represent a claim of tax exemption.
          Standee delivery is available in India only, with an estimate of 7–10 days.
        </p>
        <p>
          Orders are confirmed only after Razorpay confirms captured payment. For an NFC
          Standee, if the personalized QR has not yet been printed on the standee when you
          request cancellation, you are entitled to a refund of the amount paid, less the
          payment-gateway charges and any taxes applicable to those charges. Once the
          personalized QR has been printed on the standee, the order is not refundable, except
          where applicable law requires otherwise. A standalone digital QR PDF is not refundable
          after delivery, except where applicable law requires otherwise. If an NFC Standee is
          received defective on delivery, we will verify the issue, pick up the defective standee,
          and send a brand-new standee personalized for the same business. This is a replacement
          for a delivery defect, not a warranty; no warranty period is offered. Digital QR PDFs
          are not eligible for physical replacement. Contact us with your order reference and
          evidence of the defect so we can review the request. Nothing in this policy limits
          consumer rights or remedies that cannot be excluded by law. Both products include the
          same automatically generated, standard-layout QR PDF
          personalized with the buyer's business name and review link. The ₹999 product is a
          digital PDF for the buyer to print. The ₹1,999 product includes the NFC Standee and
          the same PDF. The PDF and review-page link are emailed after setup; the NFC Standee
          will be dispatched soon to the address provided at checkout.
        </p>
        <p>
          The one-time price includes lifetime hosting, AI-assisted review drafts and customer
          support, without a recurring subscription or monthly commercial generation allowance.
          Temporary per-session and rate limits, shared service safety budgets and anti-abuse
          protections still apply. Customers control their review wording and whether to post
          to Google. Private feedback never prevents a public review, and Google rankings or
          review outcomes are not guaranteed. The platform team manages purchased businesses;
          a buyer dashboard is not included.
        </p>
      </>
    ),
  },
  {
    title: "Refunds",
    body: (
      <p>
        This section applies to subscriptions and other paid services; the One-time QR products
        section above governs those product orders. Nothing in these Terms limits a consumer
        right or remedy that cannot be excluded by applicable law. If we cannot provide a
        service for which you have paid, you may claim a refund according
        to the timeframe specified for that service or in the applicable policy. You must submit
        your claim within that timeframe; a claim made after the stated deadline makes you
        ineligible for a refund. Any service-specific refund terms in your accepted quote or
        applicable policy also apply. ODICHAT AI LAB PVT LTD will take 16–30 days to
        process an approved refund.
      </p>
    ),
  },
  {
    title: "Business usage limits",
    body: (
      <>
        <p>
          Usage allowances are tracked separately for each business in your
          account and are not reset when you reconnect or replace a Google
          Business location, Facebook Page, Instagram account, or other social
          channel. Reconnecting keeps the business, billing history, audit
          records, and usage ledger intact. Provider-linked reviews and
          channel data may be removed after a replacement is successfully
          confirmed.
        </p>
        <p>
          The features included in each business plan are listed in the Pricing section.
          Application usage allowances are technical limits, not a promise that
          the same volume is available across an agency account. Failed provider
          requests release their reserved allowance; accepted scheduled or
          published actions count, and deleting a scheduled action does not
          refund its allowance.
        </p>
        <p>
          Provider capacity is separate from our application allowances and is
          shared across businesses connected through our bundle.social account.
          The 5-STAR.AI business allowance is 200 Google review imports per
          business per UTC calendar month; the separate
          bundle.social provider cap is shared across all connected businesses
          and is not an additional per-business entitlement. Use by other
          connected businesses can reduce remaining shared capacity. Included
          quantities in a written quote are subject to the lower of our
          application allowances and available provider capacity. Provider
          limits and throttles apply, may change under bundle.social's terms,
          and can constrain usage below application allowances.
        </p>
        <p>
          Meta usage is aggregated across all connected Facebook and Instagram
          platforms. Monthly base limits are 50 posts, 25 imported comments,
          and 500 completed media uploads. Hard daily limits are 10 posts, 5
          comment units, and 100 completed media uploads. Cross-posting consumes
          one post unit per selected destination. Each newly imported comment
          uses one daily comment unit; its single allowed reply shares that unit
          if sent on the same UTC day, while a later-day reply uses one unit on
          that day. No imported comment may receive more than one reply.
          Warnings appear at 80% of the applicable limit. Daily hard stops block
          additional activity after the daily limit is reached.
        </p>
        <p>
          Monthly overages are tiered by category block: posts, imported
          comments, and completed media uploads. The highest category multiplier
          reached applies once to the quoted base amount; category multipliers
          are not stacked or applied once per destination. Usage within a
          category's monthly base limit is 1×; the first additional block equal
          to that category's base limit is 2×, and the second additional block
          is 3×. Owners and admins can view a manual invoice estimate for
          monthly overages. The estimate is not an automatic charge, and
          5-STAR.AI does not automatically collect payment for these manual agency
          invoice estimates. The separate one-time QR checkout described above
          accepts payments through Razorpay.
        </p>
      </>
    ),
  },
  {
    title: "Intellectual property",
    body: (
      <>
        <p>
          The website and Service, including their software, design, content, and branding, are
          proprietary to ODICHAT AI LAB PVT LTD and protected by intellectual-property
          laws. You receive no ownership, title, or interest in that material. We grant you a
          limited, non-exclusive, non-transferable license to use the Service for your business
          purposes.
        </p>
        <p>
          You retain ownership of the content you submit to the Service. You grant us a license to
          use that content solely to operate and improve the Service.
        </p>
      </>
    ),
  },
  {
    title: "Termination",
    body: (
      <p>
        You may stop using the Service and close your account at any time. We may suspend or
        terminate your access if you violate these Terms, create risk or legal exposure for us, or
        if we discontinue the Service. Upon termination, your right to use the Service ends, but
        sections that by their nature should survive (such as intellectual property, disclaimers,
        and limitations of liability) will survive.
      </p>
    ),
  },
  {
    title: "Disclaimers",
    body: (
      <>
        <p>
          The Service and information or materials on the website are provided "as is" and "as
          available." Neither we nor third parties make any warranty or guarantee about their
          accuracy, timeliness, performance, completeness, or suitability for a particular purpose.
          Information and materials may contain inaccuracies or errors, and we exclude liability
          for them to the fullest extent permitted by law.
        </p>
        <p>
          You use the website and Service at your own risk and discretion and are responsible for
          independently assessing whether they meet your needs. We do not warrant that the Service
          will be uninterrupted or error-free, or that reviews collected through it will remain
          published on a third-party platform. To the fullest extent permitted by law, we disclaim
          express and implied warranties, including merchantability, fitness for a particular
          purpose, and non-infringement.
        </p>
      </>
    ),
  },
  {
    title: "Limitation of liability",
    body: (
      <p>
          To the maximum extent permitted by law, 5-STAR.AI will not be liable for any indirect,
        incidental, special, consequential, or punitive damages, or any loss of profits, revenue,
        data, or goodwill, arising out of or related to your use of the Service. Our total liability
        for any claim will not exceed the amount you paid us in the twelve months preceding the
        claim, or one hundred US dollars if you have paid us nothing.
      </p>
    ),
  },
  {
    title: "Changes to these terms",
    body: (
      <p>
        We may modify these Terms at any time without stating a reason, including when needed to
        reflect changes to the Service or applicable requirements. We will revise the "Last
        updated" date above and provide notice of material changes by email or through the Service
        where appropriate. It is your responsibility to review these Terms periodically. Your
        continued use of the Service after an update takes effect constitutes acceptance of the
        revised Terms.
      </p>
    ),
  },
  {
    title: "Force majeure",
    body: (
      <p>
        Neither party is liable for a failure or delay in performing an obligation under these
        Terms to the extent that performance is prevented or delayed by an event beyond that
        party's reasonable control. The affected party will resume performance when the event
        ends.
      </p>
    ),
  },
  {
    title: "Governing law and jurisdiction",
    body: (
      <p>
        These Terms and any dispute or claim relating to them or their enforceability are governed
        by the laws of India. The courts in Bhubaneswar, Odisha have exclusive jurisdiction over
        disputes arising out of or in connection with these Terms.
      </p>
    ),
  },
  {
    title: "Contact us",
    body: (
      <p>
        Questions or concerns about these Terms? Contact us using the information provided on this
        website, or email{" "}
        <a href="mailto:hello@5-star.ai" className="text-primary hover:underline">
          hello@5-star.ai
        </a>
        .
      </p>
    ),
  },
];

export default function Terms() {
  return (
    <LegalPage
      badge="Legal"
      title="Terms of Service"
      intro="The rules for using 5-STAR.AI — plainly stated."
      lastUpdated="December 12, 2026"
      sections={sections}
      showLegalDisclaimer
      metaTitle={TERMS_META.title}
      metaDescription={TERMS_META.description}
      path="/terms"
    />
  );
}
