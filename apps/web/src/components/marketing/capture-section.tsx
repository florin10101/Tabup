import type { ReactNode } from "react"
import { Camera, Mail, MessageSquareText, ScanLine, Upload } from "lucide-react"
import { FeatureCard } from "@/components/marketing/feature-card"
import { Reveal } from "@/components/marketing/reveal"
import { SectionHeading } from "@/components/marketing/section-heading"
import {
  EmailPreview,
  PhotoPreview,
  SmsPreview,
  UploadPreview,
} from "@/components/onboarding/steps/capture-step"

function PreviewFrame({ children }: { children: ReactNode }) {
  return <div className="flex flex-col justify-center md:h-28">{children}</div>
}

export function CaptureSection() {
  return (
    <section id="capture" aria-labelledby="capture-title" className="relative isolate scroll-mt-24 overflow-hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 py-16 sm:px-8 sm:py-20">
        <Reveal>
          <div id="capture-title" className="contents">
            <SectionHeading
              icon={ScanLine}
              title="Capture any expense"
              description="Four easy ways to record an expense. However it arrives, Tab Up securely saves it for when you need it."
            />
          </div>
        </Reveal>

        <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          <li>
            <Reveal className="h-full" delay={0}>
              <FeatureCard
                className="md:min-h-0"
                icon={Camera}
                title="Snap a photo"
                description="Snap a photo and upload it directly to your Tab Up account."
              >
                <PreviewFrame>
                  <PhotoPreview heightClassName="h-[94px]" />
                </PreviewFrame>
              </FeatureCard>
            </Reveal>
          </li>
          <li>
            <Reveal className="h-full" delay={80}>
              <FeatureCard
                className="md:min-h-0"
                icon={Upload}
                title="Upload a file"
                description="Upload photos or PDFs straight from your phone or computer."
              >
                <PreviewFrame>
                  <UploadPreview />
                </PreviewFrame>
              </FeatureCard>
            </Reveal>
          </li>
          <li>
            <Reveal className="h-full" delay={160}>
              <FeatureCard
                className="md:min-h-0"
                icon={Mail}
                title="Forward by email"
                description="Forward orders and invoices directly to your Tab Up account."
              >
                <PreviewFrame>
                  <EmailPreview />
                </PreviewFrame>
              </FeatureCard>
            </Reveal>
          </li>
          <li>
            <Reveal className="h-full" delay={240}>
              <FeatureCard
                className="md:min-h-0"
                icon={MessageSquareText}
                title="Text it in"
                description="Text an expense and it&apos;ll land in your Tab Up account."
              >
                <PreviewFrame>
                  <SmsPreview />
                </PreviewFrame>
              </FeatureCard>
            </Reveal>
          </li>
        </ul>
      </div>
    </section>
  )
}
