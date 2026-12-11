import React, { useState, useEffect } from 'react';
import { useApp } from '../../lib/store';
import { apiUrl } from '../../lib/apiConfig';
import {
  Printer,
  QrCode,
  CreditCard,
  CheckCircle2,
  ArrowRight,
  Smartphone,
  Zap,
  Check,
  X,
  FileText,
  Clock,
  Laptop,
  Layers,
  SlidersHorizontal,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { CustomerHowItWorks } from './CustomerHowItWorks';
import { FaqAccordion } from './FaqAccordion';

export const LandingPage: React.FC = () => {
  const { navigate, plans, setIsQrScannerOpen } = useApp();

  // Billing period toggle (Monthly / Yearly)
  const [billingPeriod, setBillingPeriod] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');

  // Live SaaS Pricing Plans from Database
  const [livePlans, setLivePlans] = useState<any[]>([]);

  // Interactive Agent Preview active printer tab
  const [agentPrinterTab, setAgentPrinterTab] = useState<'laser' | 'color' | 'heavy'>('laser');

  useEffect(() => {
    let cancelled = false;
    async function fetchLivePlans() {
      try {
        const res = await fetch(apiUrl('/api/public/plans'));
        const data = await res.json();
        if (!cancelled && data.success && Array.isArray(data.plans) && data.plans.length > 0) {
          setLivePlans(data.plans);
        }
      } catch (err) {
        console.warn('[LandingPage] Using fallback store plans:', err);
      }
    }
    fetchLivePlans();
    return () => {
      cancelled = true;
    };
  }, []);

  const displayPlans = livePlans.length > 0 ? livePlans : (plans.length > 0 ? plans : [
    {
      id: 'starter',
      name: 'Starter',
      tagline: '7-Day Free Trial · Ideal for independent Xerox counters',
      priceMonthly: 399,
      priceYearly: 3830,
      maxPrinters: 1,
      isRecommended: false,
      features: [
        '500 print jobs per billing period',
        '1 registered Windows printer connection',
        '7-Day Free Starter Trial',
        'Customer QR Self-Service Upload',
        'Instant UPI & Razorpay Payments',
        'Automated Print Spooling'
      ]
    },
    {
      id: 'growth',
      name: 'Growth',
      tagline: 'Recommended for busy college & market photocopy shops',
      priceMonthly: 699,
      priceYearly: 6710,
      maxPrinters: 5,
      isRecommended: true,
      features: [
        '2,000 print jobs per billing period',
        'Up to 5 registered printer connections',
        'Smart capability-based printer routing',
        'Multiple concurrent printer queues',
        'Detailed revenue & job analytics',
        'Priority queue management'
      ]
    },
    {
      id: 'business',
      name: 'Business',
      tagline: 'Introductory Offer ₹1,199/mo (Reg. ₹1,499) · Commercial print hubs',
      priceMonthly: 1199,
      priceYearly: 14390,
      maxPrinters: 10,
      isRecommended: false,
      features: [
        '5,000 print jobs per billing period',
        'Up to 10 registered printer connections',
        'Dynamic load balancing across printers',
        'Automated queue optimization',
        'Printer jam & failover monitoring',
        'Priority technical onboarding'
      ]
    }
  ]);


  return (
    <div className="min-h-screen bg-[#F7F8F7] text-[#111111] font-['Manrope',sans-serif] selection:bg-[#E8F8EC] selection:text-[#008F25]">
      {/* Subtle Background Grid Pattern */}
      <div
        className="fixed inset-0 pointer-events-none opacity-[0.45] z-0"
        style={{
          backgroundImage: `
            linear-gradient(to right, #E1E7E1 1px, transparent 1px),
            linear-gradient(to bottom, #E1E7E1 1px, transparent 1px)
          `,
          backgroundSize: '24px 24px'
        }}
      />

      <div className="relative z-10">
        {/* ========================================================================= */}
        {/* SECTION 1: HERO SECTION                                                   */}
        {/* ========================================================================= */}
        <section id="hero" className="pt-8 sm:pt-14 pb-14 sm:pb-24 overflow-hidden border-b border-[#E1E7E1]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              {/* Left Column: Value Proposition & Copy */}
              <div className="lg:col-span-7 space-y-5 sm:space-y-6 text-left">
                {/* Brand Tagline Badge */}
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#00851B] text-[#007A1F] text-xs font-semibold tracking-wide shadow-2xs">
                  <span className="text-[#00851B] text-sm" aria-hidden="true">★</span>
                  <span>QR Code Printing &amp; Print Shop Automation</span>
                </div>

                {/* Single Semantic H1 */}
                <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-[50px] font-extrabold text-[#111111] leading-[1.13] tracking-tight text-balance">
                  EasyToPrint — <span className="text-[#00851B]">Smart Online Printing</span> &amp; Print Shop Automation
                </h1>

                {/* Value Proposition Copy */}
                <p className="text-base sm:text-lg text-[#4B554D] max-w-2xl leading-relaxed">
                  Simplify online document printing with QR code uploads, digital print queues, automatic PDF page counting, and instant UPI payments. Built for photocopy counters, Xerox shops, and print centres to automate multi-printer workflows from one Windows desktop agent.
                </p>

                {/* CTA Buttons (48px mobile touch targets) */}
                <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  {/* Customer Scan QR Button */}
                  <button
                    type="button"
                    onClick={() => setIsQrScannerOpen(true)}
                    className="inline-flex items-center justify-center gap-2.5 min-h-[48px] px-6 py-3.5 rounded-xl bg-[#00851B] hover:bg-[#006F16] text-white text-base font-semibold shadow-md shadow-[#00851B]/25 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                    title="Scan EasyToPrint Counter QR Code"
                  >
                    <QrCode className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                    <span>Scan QR to Print</span>
                  </button>

                  <a
                    href="/auth/register"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/auth/register');
                    }}
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3.5 rounded-xl bg-white hover:bg-[#F7F8F7] text-[#111111] border border-[#CBD5CE] text-base font-semibold active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shadow-2xs"
                  >
                    <span>Start 7-Day Free Trial</span>
                    <ArrowRight className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3.5 rounded-xl bg-transparent hover:bg-slate-100/80 text-[#3F4841] hover:text-[#111111] text-base font-semibold active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <span>See How It Works</span>
                  </button>
                </div>

                {/* 4 Feature Highlights */}
                <div className="pt-3 grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { label: 'No App Required', icon: <Smartphone className="w-4 h-4 text-[#00851B]" aria-hidden="true" /> },
                    { label: 'Instant UPI Checkout', icon: <CreditCard className="w-4 h-4 text-[#00851B]" aria-hidden="true" /> },
                    { label: 'Automated Queues', icon: <Zap className="w-4 h-4 text-[#00851B]" aria-hidden="true" /> },
                    { label: 'Windows Print Agent', icon: <Printer className="w-4 h-4 text-[#00851B]" aria-hidden="true" /> }
                  ].map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-white border border-[#E1E7E1] flex items-center gap-2 text-xs sm:text-[13px] font-semibold text-[#111111] shadow-2xs"
                    >
                      <div className="p-1.5 rounded-lg bg-[#E8F8EC] shrink-0">
                        {item.icon}
                      </div>
                      <span className="leading-tight">{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Column: Hero Visual Product Showcase (Desktop only) */}
              <div className="hidden lg:block lg:col-span-5 relative" aria-label="EasyToPrint Shop Console interface preview">
                {/* Floating Status Indicator Badges */}
                <div className="relative mx-auto max-w-lg lg:max-w-none">
                  {/* Floating Indicator 1: Agent Connected */}
                  <div
                    className="absolute -top-4 -left-3 sm:-left-6 z-20 px-3 py-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-[#E1E7E1] shadow-lg flex items-center gap-2 text-xs font-bold text-[#111111] etp-float-badge"
                  >
                    <span className="w-2 h-2 rounded-full bg-[#00851B] animate-ping" aria-hidden="true" />
                    <span>Agent Connected</span>
                  </div>

                  {/* Floating Indicator 2: Payment Successful */}
                  <div
                    style={{ animationDelay: '0.5s' }}
                    className="absolute top-1/4 -right-3 sm:-right-6 z-20 px-3.5 py-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-[#A7F3D0] shadow-lg flex items-center gap-2 text-xs font-bold text-[#007A1F] etp-float-badge"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#00851B]" aria-hidden="true" />
                    <span>UPI Confirmed</span>
                  </div>

                  {/* Floating Indicator 3: Printer Online */}
                  <div
                    style={{ animationDelay: '1s' }}
                    className="absolute -bottom-4 left-4 z-20 px-3 py-1.5 rounded-xl bg-white/95 backdrop-blur-md border border-[#E1E7E1] shadow-lg flex items-center gap-2 text-xs font-bold text-[#111111] etp-float-badge"
                  >
                    <Printer className="w-4 h-4 text-[#00851B]" aria-hidden="true" />
                    <span>HP LaserJet Ready</span>
                  </div>

                  {/* Floating Indicator 4: Spooling Job */}
                  <div
                    style={{ animationDelay: '1.5s' }}
                    className="absolute bottom-16 -right-2 sm:-right-4 z-20 px-3 py-1.5 rounded-xl bg-[#E8F8EC] border border-[#A7F3D0] shadow-lg flex items-center gap-2 text-xs font-bold text-[#007A1F] etp-float-badge"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#00851B] animate-spin" aria-hidden="true" />
                    <span>Auto-Spooling PDF</span>
                  </div>

                  {/* Main Desktop Showcase Frame */}
                  <div className="rounded-2xl border border-[#E1E7E1] bg-white shadow-xl overflow-hidden">
                    {/* Window Titlebar */}
                    <div className="bg-[#F7F8F7] border-b border-[#E1E7E1] px-4 py-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-rose-400/80" aria-hidden="true" />
                        <div className="w-3 h-3 rounded-full bg-amber-400/80" aria-hidden="true" />
                        <div className="w-3 h-3 rounded-full bg-emerald-400/80" aria-hidden="true" />
                        <span className="text-xs font-semibold text-[#4B554D] ml-2">Shop Console Preview</span>
                      </div>
                      <span className="text-[11px] font-mono font-bold text-[#007A1F] bg-[#E8F8EC] px-2 py-0.5 rounded border border-[#A7F3D0]">
                        SAMPLE VIEW
                      </span>
                    </div>

                    {/* Dashboard Preview Body */}
                    <div className="p-4 sm:p-5 space-y-4">
                      {/* Metric Strips */}
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="p-2.5 rounded-xl bg-[#F7F8F7] border border-[#E1E7E1]">
                          <span className="text-[10px] text-[#646B65] font-semibold block">Today's Orders</span>
                          <span className="text-lg font-bold text-[#111111] tabular-nums">48 Jobs</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#F7F8F7] border border-[#E1E7E1]">
                          <span className="text-[10px] text-[#646B65] font-semibold block">Counter Revenue</span>
                          <span className="text-lg font-bold text-[#008F25] tabular-nums">₹1,420</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[#F7F8F7] border border-[#E1E7E1]">
                          <span className="text-[10px] text-[#646B65] font-semibold block">Active Queue</span>
                          <span className="text-lg font-bold text-[#111111] tabular-nums">2 Spooling</span>
                        </div>
                      </div>

                      {/* Windows Print Agent Interface Mockup Sub-card */}
                      <div className="rounded-xl border border-[#A7F3D0] bg-[#E8F8EC]/40 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-md bg-[#00B32D] text-white flex items-center justify-center">
                              <Laptop className="w-3.5 h-3.5" />
                            </div>
                            <span className="text-xs font-bold text-[#111111]">EasyToPrint Windows Agent v1.4.2</span>
                          </div>
                          <span className="text-[10px] font-semibold text-[#008F25] flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#00B32D]" />
                            Win32 Spooler Active
                          </span>
                        </div>

                        {/* Connected Printers Table */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-[#E1E7E1] text-xs">
                            <div className="flex items-center gap-2">
                              <Printer className="w-3.5 h-3.5 text-[#00B32D]" />
                              <span className="font-semibold text-[#111111]">HP LaserJet P1007</span>
                              <span className="text-[10px] text-[#646B65]">(A4 Black &amp; White)</span>
                            </div>
                            <span className="text-[10px] font-bold text-[#008F25] bg-[#E8F8EC] px-1.5 py-0.5 rounded">Ready</span>
                          </div>
                          <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-[#E1E7E1] text-xs">
                            <div className="flex items-center gap-2">
                              <Printer className="w-3.5 h-3.5 text-[#00B32D]" />
                              <span className="font-semibold text-[#111111]">Canon G3000 Series</span>
                              <span className="text-[10px] text-[#646B65]">(Color + Photo)</span>
                            </div>
                            <span className="text-[10px] font-bold text-[#008F25] bg-[#E8F8EC] px-1.5 py-0.5 rounded">Ready</span>
                          </div>
                        </div>
                      </div>

                      {/* Live Print Job Feed */}
                      <div className="border border-[#E1E7E1] rounded-xl p-3 bg-white space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#111111]">Recent Auto-Dispatched Print Job</span>
                          <span className="text-[11px] text-[#646B65]">Order #EP-8902</span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-[#646B65]">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-[#00B32D]" />
                            <span className="font-semibold text-[#111111]">Admit_Card_2026.pdf</span>
                            <span>· 2 Copies · Double Sided</span>
                          </div>
                          <span className="font-bold text-[#008F25] flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" /> Printed
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 2: SMART PRINTING FEATURES                                        */}
        {/* ========================================================================= */}
        <section id="platform" className="py-14 sm:py-22 border-b border-[#E1E7E1] bg-white scroll-mt-20">
          <div id="benefits" className="scroll-mt-20" />
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-3 mb-12 sm:mb-14">
              <span className="inline-block text-xs font-bold text-[#007A1F] bg-[#E8F8EC] px-3 py-1 rounded-full border border-[#A7F3D0]">
                Built for Modern Print &amp; Xerox Counters
              </span>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-[#111111] tracking-tight">
                Smart Printing Features
              </h2>
              <p className="text-base text-[#4B554D] leading-relaxed">
                EasyToPrint connects customer smartphones, your cloud print shop dashboard, and physical Windows printers into one automated document printing workflow—eliminating WhatsApp forwarding, USB drive delays, and manual payment chasing.
              </p>
            </div>

            {/* 6-Feature Grid with readable 14-15px copy */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {/* Feature 1 */}
              <article className="p-5 sm:p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-2.5 hover:border-[#A7F3D0] transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#E8F8EC] text-[#00851B] flex items-center justify-center font-bold">
                  <ShieldCheck className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#111111]">Encrypted Document Privacy</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Uploaded PDF and image files transfer over encrypted TLS connections and are automatically purged after printing finishes—keeping customer IDs, resumes, and exam admit cards off shop desktops and free from USB drive malware.
                </p>
              </article>

              {/* Feature 2 */}
              <article className="p-5 sm:p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-2.5 hover:border-[#A7F3D0] transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#E8F8EC] text-[#00851B] flex items-center justify-center font-bold">
                  <CreditCard className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#111111]">Instant Razorpay UPI Checkout</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Customers pay exact per-page totals upfront via Google Pay, PhonePe, Paytm, BHIM UPI, or cards before a document enters the active print queue—removing unpaid prints and loose-change bottlenecks at peak hours.
                </p>
              </article>

              {/* Feature 3 */}
              <article className="p-5 sm:p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-2.5 hover:border-[#A7F3D0] transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#E8F8EC] text-[#00851B] flex items-center justify-center font-bold">
                  <Printer className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#111111]">Works With Existing Windows Printers</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Connect your current USB or local network printers—including HP, Canon, Epson, Brother, Ricoh, Kyocera, and Konica Minolta—through the native Windows Print Spooler without buying proprietary kiosk hardware.
                </p>
              </article>

              {/* Feature 4 */}
              <article className="p-5 sm:p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-2.5 hover:border-[#A7F3D0] transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#E8F8EC] text-[#00851B] flex items-center justify-center font-bold">
                  <Zap className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#111111]">Digital Print Queue Automation</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Verified paid print jobs stream automatically to your Windows Desktop Agent within seconds. Pause, resume, retry, or inspect every queued document across single or multi-printer counters from one screen.
                </p>
              </article>

              {/* Feature 5 */}
              <article className="p-5 sm:p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-2.5 hover:border-[#A7F3D0] transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#E8F8EC] text-[#00851B] flex items-center justify-center font-bold">
                  <Smartphone className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#111111]">Zero-App QR Self-Service</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Walk-in customers scan your shop counter QR standee using their phone camera and complete PDF or image uploads directly in Chrome or Safari—no mobile app installation or customer account creation required.
                </p>
              </article>

              {/* Feature 6 */}
              <article className="p-5 sm:p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-2.5 hover:border-[#A7F3D0] transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#E8F8EC] text-[#00851B] flex items-center justify-center font-bold">
                  <Layers className="w-5 h-5 stroke-[2.2]" aria-hidden="true" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#111111]">Automatic Page Counting &amp; Smart Routing</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  EasyToPrint detects exact PDF page counts, renders live print previews, applies your shop's INR rate card for B&amp;W, Color, A4, Legal, and duplex options, and routes each job to a compatible printer automatically.
                </p>
              </article>
            </div>

            {/* Reference-Styled Single Green Ticker Ribbon Banner */}
            <div className="mt-14 overflow-hidden rounded-2xl bg-[#00851B] shadow-md shadow-emerald-700/20 py-3.5 sm:py-4" aria-hidden="true">
              <div className="relative flex overflow-x-hidden">
                <div className="animate-marquee whitespace-nowrap flex items-center gap-7 sm:gap-9 text-xs sm:text-sm md:text-[15px] font-bold text-white tracking-wide">
                  <span>Smart Printing</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>24/7 Service</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Encrypted Files</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Zero Queues</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Contactless Prints</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Instant Print</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Smart Printing</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>24/7 Service</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Encrypted Files</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Zero Queues</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Contactless Prints</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Instant Print</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Smart Printing</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>24/7 Service</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Encrypted Files</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Zero Queues</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Contactless Prints</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                  <span>Instant Print</span>
                  <span className="text-white/80 text-xs sm:text-sm">✦</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 3: HOW EASYTOPRINT WORKS (CUSTOMER + SHOP OWNER FLOWS)            */}
        {/* ========================================================================= */}
        <section id="how-it-works" className="py-14 sm:py-22 border-b border-[#E1E7E1] bg-[#F7F8F7]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-3 mb-12 sm:mb-14">
              <span className="inline-block text-xs font-bold text-[#007A1F] bg-[#E8F8EC] px-3 py-1 rounded-full border border-[#A7F3D0]">
                End-to-End Printing Workflow
              </span>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-[#111111] tracking-tight text-balance">
                How EasyToPrint Works
              </h2>
              <p className="text-base text-[#4B554D] leading-relaxed">
                Customers scan your counter QR code, upload PDF or image documents, customize print settings, and pay via UPI in seconds—while shop owners automate multi-printer queues with a quick Windows desktop setup.
              </p>
            </div>

            {/* Customer Side: 4 Visual Green Cards with Mobile Screens (Eagerly rendered for zero CLS & instant SEO) */}
            <CustomerHowItWorks
              onOpenQrScanner={() => setIsQrScannerOpen(true)}
              onFindShop={() => setIsQrScannerOpen(true)}
            />

            {/* Shop Owner Side: 4 Connected Setup Step Cards */}
            <div className="mt-14 pt-12 border-t border-[#E1E7E1]">
              <div className="mb-8 space-y-1.5 text-left">
                <p className="text-xs font-bold uppercase tracking-wider text-[#007A1F]">
                  For Print Shop Owners · Quick Counter Setup
                </p>
                <h3 className="text-xl sm:text-2xl font-extrabold text-[#111111] tracking-tight">
                  Get Your Printing Shop Running in 4 Simple Steps
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6 relative">
              {/* Step 1 */}
              <div className="p-6 rounded-2xl bg-white border border-[#E1E7E1] shadow-xs flex flex-col justify-between space-y-4 hover:border-[#A7F3D0] transition-colors relative group">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-9 h-9 rounded-xl bg-[#00B32D] text-white flex items-center justify-center font-bold text-sm shadow-xs">
                      01
                    </span>
                    <span className="text-[11px] font-semibold text-[#008F25] bg-[#E8F8EC] px-2 py-0.5 rounded">
                      Step 1
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-[#111111]">Create Your Shop Account</h4>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Register your printing business and set up your shop on EasyToPrint. Choose your shop slug, pricing per page, and payment details.
                  </p>
                </div>
                {/* Step Mockup visual */}
                <div className="p-3 rounded-xl bg-[#F7F8F7] border border-[#E1E7E1] text-[11px] space-y-1.5 font-mono">
                  <div className="flex items-center gap-1.5 text-[#008F25]">
                    <Check className="w-3.5 h-3.5" />
                    <span>Shop Created: /s/counter1</span>
                  </div>
                  <div className="text-[#646B65]">UPI Payout: Linked</div>
                </div>
              </div>

              {/* Step 2 */}
              <div className="p-6 rounded-2xl bg-white border border-[#E1E7E1] shadow-xs flex flex-col justify-between space-y-4 hover:border-[#A7F3D0] transition-colors relative group">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-9 h-9 rounded-xl bg-[#00B32D] text-white flex items-center justify-center font-bold text-sm shadow-xs">
                      02
                    </span>
                    <span className="text-[11px] font-semibold text-[#008F25] bg-[#E8F8EC] px-2 py-0.5 rounded">
                      Step 2
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-[#111111]">Connect EasyToPrint Agent</h4>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Install the Windows desktop Agent and securely connect it to your shop account using your shop credentials and safe DPAPI vault token.
                  </p>
                </div>
                {/* Step Mockup visual */}
                <div className="p-3 rounded-xl bg-[#F7F8F7] border border-[#E1E7E1] text-[11px] space-y-1.5 font-mono">
                  <div className="flex items-center gap-1.5 text-[#008F25]">
                    <Check className="w-3.5 h-3.5" />
                    <span>Agent Connected: Win32 PC</span>
                  </div>
                  <div className="text-[#646B65]">Secure Storage: DPAPI Encrypted</div>
                </div>
              </div>

              {/* Step 3 */}
              <div className="p-6 rounded-2xl bg-white border border-[#E1E7E1] shadow-xs flex flex-col justify-between space-y-4 hover:border-[#A7F3D0] transition-colors relative group">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-9 h-9 rounded-xl bg-[#00B32D] text-white flex items-center justify-center font-bold text-sm shadow-xs">
                      03
                    </span>
                    <span className="text-[11px] font-semibold text-[#008F25] bg-[#E8F8EC] px-2 py-0.5 rounded">
                      Step 3
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-[#111111]">Connect Your Printers</h4>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Discover, configure and register your physical printers. Automatically detect supported printer capabilities (paper sizes, B&amp;W/Color).
                  </p>
                </div>
                {/* Step Mockup visual */}
                <div className="p-3 rounded-xl bg-[#F7F8F7] border border-[#E1E7E1] text-[11px] space-y-1.5 font-mono">
                  <div className="flex items-center gap-1.5 text-[#008F25]">
                    <Check className="w-3.5 h-3.5" />
                    <span>2 Printers Registered</span>
                  </div>
                  <div className="text-[#646B65]">Spooler: Ready &amp; Listening</div>
                </div>
              </div>

              {/* Step 4 */}
              <div className="p-6 rounded-2xl bg-white border border-[#E1E7E1] shadow-xs flex flex-col justify-between space-y-4 hover:border-[#A7F3D0] transition-colors relative group">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-9 h-9 rounded-xl bg-[#00B32D] text-white flex items-center justify-center font-bold text-sm shadow-xs">
                      04
                    </span>
                    <span className="text-[11px] font-semibold text-[#008F25] bg-[#E8F8EC] px-2 py-0.5 rounded">
                      Step 4
                    </span>
                  </div>
                  <h4 className="text-base font-bold text-[#111111]">Start Accepting Orders</h4>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Generate your branded shop QR code counter standee and start receiving customer print orders automatically. Zero manual steps.
                  </p>
                </div>
                {/* Step Mockup visual */}
                <div className="p-3 rounded-xl bg-[#E8F8EC] border border-[#A7F3D0] text-[11px] space-y-1.5 font-mono text-[#008F25]">
                  <div className="flex items-center gap-1.5 font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>QR Code Generated</span>
                  </div>
                  <div className="text-xs">Ready for Customer Scans 🚀</div>
                </div>
              </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 4: CUSTOMER PRINTING PROCESS                                      */}
        {/* ========================================================================= */}
        <section id="features" className="py-14 sm:py-22 border-b border-[#E1E7E1] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-3 mb-12 sm:mb-14">
              <span className="inline-block text-xs font-bold text-[#007A1F] bg-[#E8F8EC] px-3 py-1 rounded-full border border-[#A7F3D0]">
                Fast Walk-In Document Printing
              </span>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-[#111111] tracking-tight">
                Print Documents in Three Simple Steps
              </h2>
              <p className="text-base text-[#4B554D] leading-relaxed">
                Give walk-in customers a private, faster way to print PDF and image files straight from their smartphones—without forwarding personal documents on WhatsApp, carrying USB drives, or waiting in crowded counter lines.
              </p>
            </div>

            {/* Core 3-Step Summary Strip */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-10">
              <div className="p-5 sm:p-6 rounded-2xl bg-[#E8F8EC]/60 border border-[#A7F3D0] space-y-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#007A1F]">Step 01 · Upload</span>
                <h3 className="text-lg font-bold text-[#111111]">Scan Shop QR &amp; Upload Files</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Point any smartphone camera at the shop's EasyToPrint QR standee to open the counter upload portal and pick PDF, JPG, or PNG documents instantly.
                </p>
              </div>
              <div className="p-5 sm:p-6 rounded-2xl bg-[#E8F8EC]/60 border border-[#A7F3D0] space-y-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#007A1F]">Step 02 · Customize</span>
                <h3 className="text-lg font-bold text-[#111111]">Preview &amp; Select Print Settings</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Inspect live page previews and choose Black &amp; White or Color, A4 or Legal paper, single or double-sided layout, custom page ranges, and exact copy count.
                </p>
              </div>
              <div className="p-5 sm:p-6 rounded-2xl bg-[#E8F8EC]/60 border border-[#A7F3D0] space-y-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#007A1F]">Step 03 · Pay &amp; Collect</span>
                <h3 className="text-lg font-bold text-[#111111]">Pay via UPI &amp; Track Live Status</h3>
                <p className="text-sm text-[#4B554D] leading-relaxed">
                  Complete secure Razorpay UPI or card payment. Your job enters the digital print queue automatically and notifies you when finished prints are ready for pickup.
                </p>
              </div>
            </div>

            {/* 6 Detailed Capabilities in a Clean Responsive 3x2 Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {/* Feature 1 */}
              <div className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-4 hover:border-[#A7F3D0] transition-all">
                <div className="w-12 h-12 rounded-xl bg-[#E8F8EC] text-[#00B32D] flex items-center justify-center font-bold">
                  <QrCode className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-[#111111]">1. Scan &amp; Get Started</h3>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Scan the shop's counter QR code to access printing services instantly in any mobile browser, without installing an application or creating an account.
                  </p>
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setIsQrScannerOpen(true)}
                    className="w-full p-2.5 rounded-xl bg-white hover:bg-[#E8F8EC] border border-[#E1E7E1] hover:border-[#A7F3D0] text-[#00A61C] flex items-center justify-center gap-2 text-xs font-semibold transition-all cursor-pointer shadow-2xs"
                  >
                    <QrCode className="w-4 h-4 text-[#00A61C]" />
                    <span>Scan Counter QR Code</span>
                  </button>
                </div>
              </div>

              {/* Feature 2 */}
              <div className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-4 hover:border-[#A7F3D0] transition-all">
                <div className="w-12 h-12 rounded-xl bg-[#E8F8EC] text-[#00B32D] flex items-center justify-center font-bold">
                  <FileText className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-[#111111]">2. Easy File Upload</h3>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Upload PDF documents directly from smartphone storage, Google Drive, or WhatsApp shares in just a couple of taps with live page count inspection.
                  </p>
                </div>
                <div className="pt-2">
                  <div className="p-3 rounded-xl bg-white border border-[#E1E7E1] flex items-center gap-3 text-xs">
                    <Check className="w-4 h-4 text-[#00B32D]" />
                    <span className="font-semibold text-[#111111]">Automatic Page Counter &amp; Previews</span>
                  </div>
                </div>
              </div>

              {/* Feature 3 */}
              <div className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-4 hover:border-[#A7F3D0] transition-all">
                <div className="w-12 h-12 rounded-xl bg-[#E8F8EC] text-[#00B32D] flex items-center justify-center font-bold">
                  <SlidersHorizontal className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-[#111111]">3. Customize Your Prints</h3>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Choose paper size (A4, Legal), color mode (Black &amp; White vs Color), single or double-sided, and number of copies with live price calculations.
                  </p>
                </div>
                <div className="pt-2">
                  <div className="p-3 rounded-xl bg-white border border-[#E1E7E1] flex items-center gap-3 text-xs">
                    <Check className="w-4 h-4 text-[#00B32D]" />
                    <span className="font-semibold text-[#111111]">Real-time Printer Capability Sync</span>
                  </div>
                </div>
              </div>

              {/* Feature 4 */}
              <div className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-4 hover:border-[#A7F3D0] transition-all">
                <div className="w-12 h-12 rounded-xl bg-[#E8F8EC] text-[#00B32D] flex items-center justify-center font-bold">
                  <CreditCard className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-[#111111]">4. Secure Online Payments</h3>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Pay for print orders quickly and securely using supported digital payment methods (Google Pay, PhonePe, Paytm, Cards) with automated instant receipts.
                  </p>
                </div>
                <div className="pt-2">
                  <div className="p-3 rounded-xl bg-white border border-[#E1E7E1] flex items-center gap-3 text-xs">
                    <Check className="w-4 h-4 text-[#00B32D]" />
                    <span className="font-semibold text-[#111111]">Instant UPI Webhook Reconciliation</span>
                  </div>
                </div>
              </div>

              {/* Feature 5 */}
              <div className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-4 hover:border-[#A7F3D0] transition-all">
                <div className="w-12 h-12 rounded-xl bg-[#E8F8EC] text-[#00B32D] flex items-center justify-center font-bold">
                  <Zap className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-[#111111]">5. Automatic Printing</h3>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Once payment is confirmed, the print job is automatically sent to the connected counter printer for processing. Staff don't have to touch a mouse.
                  </p>
                </div>
                <div className="pt-2">
                  <div className="p-3 rounded-xl bg-white border border-[#E1E7E1] flex items-center gap-3 text-xs">
                    <Check className="w-4 h-4 text-[#00B32D]" />
                    <span className="font-semibold text-[#111111]">Zero-click Spooler Dispatch</span>
                  </div>
                </div>
              </div>

              {/* Feature 6 */}
              <div className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-4 hover:border-[#A7F3D0] transition-all">
                <div className="w-12 h-12 rounded-xl bg-[#E8F8EC] text-[#00B32D] flex items-center justify-center font-bold">
                  <Clock className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-[#111111]">6. Real-Time Order Tracking</h3>
                  <p className="text-xs text-[#646B65] leading-relaxed">
                    Track print job status live on the customer's phone—from Uploaded, to Spooling, to Printing, to Completed. Customers know the exact moment their papers are ready.
                  </p>
                </div>
                <div className="pt-2">
                  <div className="p-3 rounded-xl bg-white border border-[#E1E7E1] flex items-center gap-3 text-xs">
                    <Check className="w-4 h-4 text-[#00B32D]" />
                    <span className="font-semibold text-[#111111]">Live Progress Indicator Screen</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 5: SIMPLIFY YOUR PRINT SHOP OPERATIONS (DESKTOP PRINT AGENT)      */}
        {/* ========================================================================= */}
        <section id="desktop-agent" className="py-14 sm:py-22 border-b border-[#E1E7E1] bg-[#F7F8F7]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left Column: Key Features List */}
              <div className="lg:col-span-5 space-y-6">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#E8F8EC] border border-[#A7F3D0] text-[#007A1F] text-xs font-bold">
                  <Laptop className="w-3.5 h-3.5 text-[#00851B]" aria-hidden="true" />
                  <span>Native Windows Print Spooler Engine</span>
                </div>

                <div className="space-y-3">
                  <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-[#111111] tracking-tight">
                    Simplify Your Print Shop Operations
                  </h2>
                  <p className="text-base text-[#4B554D] leading-relaxed">
                    Run high-volume print queues effortlessly with the EasyToPrint Windows Desktop Print Agent. Manage connected laser and color printers, monitor real-time hardware readiness, and dispatch verified paid jobs automatically without repetitive print dialogs.
                  </p>
                </div>

                <div className="space-y-4 pt-2">
                  {[
                    {
                      title: 'Multiple Printer Management',
                      desc: 'Connect and manage multiple USB or network printers simultaneously from one Windows PC.'
                    },
                    {
                      title: 'Live Printer Status Monitoring',
                      desc: 'Monitor printer online status, spooler state, and tray availability in real time.'
                    },
                    {
                      title: 'Centralized Digital Print Queue',
                      desc: 'View, pause, resume, or retry print jobs per printer with clear queue visibility.'
                    },
                    {
                      title: 'Automatic Job Processing',
                      desc: 'Dispatch paid customer PDF and image orders automatically after payment confirmation.'
                    },
                    {
                      title: 'Printer Capability Detection',
                      desc: 'Sync supported paper sizes, color modes, and duplex capabilities to your customer portal.'
                    },
                    {
                      title: 'Secure Desktop-Based Control',
                      desc: 'Protect shop credentials with Windows DPAPI encryption while keeping counter staff in control.'
                    }
                  ].map((feat, idx) => (
                    <div key={idx} className="flex items-start gap-3">
                      <div className="w-6 h-6 rounded-full bg-[#E8F8EC] text-[#00851B] flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-[#111111]">{feat.title}</h3>
                        <p className="text-sm text-[#4B554D] mt-0.5 leading-relaxed">{feat.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-4 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
                  <a
                    href="/print-agent-software"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/print-agent-software');
                    }}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-white border border-[#CBD5CE] hover:border-[#00851B] text-sm font-bold text-[#111111] hover:text-[#007A1F] shadow-2xs transition-all cursor-pointer"
                  >
                    <span>Explore Windows Print Agent</span>
                    <ArrowRight className="w-4 h-4 text-[#00851B]" aria-hidden="true" />
                  </a>
                  <a
                    href="/features"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/features');
                    }}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E8F8EC] text-sm font-bold text-[#007A1F] hover:bg-[#A7F3D0]/50 transition-all cursor-pointer"
                  >
                    <span>View All Platform Features</span>
                  </a>
                </div>
              </div>

              {/* Right Column: Large Windows Desktop Application Mockup */}
              <div className="lg:col-span-7">
                <div className="rounded-2xl border border-[#E1E7E1] bg-white shadow-xl overflow-hidden font-['Manrope',sans-serif]">
                  {/* Windows Title Bar */}
                  <div className="bg-[#F7F8F7] border-b border-[#E1E7E1] px-4 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Printer className="w-4 h-4 text-[#00B32D]" />
                      <span className="text-xs font-bold text-[#111111]">EasyToPrint Desktop Agent (Win32 Spooler)</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-bold text-[#008F25] bg-[#E8F8EC] px-2 py-0.5 rounded border border-[#A7F3D0] flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#00B32D]" />
                        ONLINE &amp; SPOOLING
                      </span>
                    </div>
                  </div>

                  {/* Agent Header Bar */}
                  <div className="p-4 border-b border-[#E1E7E1] flex flex-wrap items-center justify-between gap-3 bg-white">
                    <div>
                      <h3 className="text-base font-bold text-[#111111]">Counter Hardware Orchestrator</h3>
                      <p className="text-xs text-[#646B65]">Paired Shop: Main Station (ID: AP-8849-WIN)</p>
                    </div>

                    {/* Printer Switch Tabs */}
                    <div className="flex items-center gap-1 p-1 bg-[#F7F8F7] rounded-lg border border-[#E1E7E1] text-xs">
                      <button
                        type="button"
                        onClick={() => setAgentPrinterTab('laser')}
                        className={`px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                          agentPrinterTab === 'laser' ? 'bg-white text-[#111111] shadow-2xs' : 'text-[#646B65]'
                        }`}
                      >
                        HP LaserJet (B&amp;W)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAgentPrinterTab('color')}
                        className={`px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                          agentPrinterTab === 'color' ? 'bg-white text-[#111111] shadow-2xs' : 'text-[#646B65]'
                        }`}
                      >
                        Canon Inkjet (Color)
                      </button>
                    </div>
                  </div>

                  {/* Printer Cards & Status */}
                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl border border-[#A7F3D0] bg-[#E8F8EC]/30 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-[#111111]">HP LaserJet P1007</span>
                          <span className="text-[10px] font-bold text-[#008F25] bg-white px-2 py-0.5 rounded border border-[#A7F3D0]">
                            Ready &bull; Active
                          </span>
                        </div>
                        <p className="text-[11px] text-[#646B65]">A4 Mono &bull; Spooler Lock Clear &bull; 0 Queue Lag</p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-[#E1E7E1] bg-white space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-[#111111]">Canon G3000 Series</span>
                          <span className="text-[10px] font-bold text-[#008F25] bg-[#E8F8EC] px-2 py-0.5 rounded border border-[#A7F3D0]">
                            Ready &bull; Idle
                          </span>
                        </div>
                        <p className="text-[11px] text-[#646B65]">A4 Color / Photo &bull; Capabilities Synced</p>
                      </div>
                    </div>

                    {/* Realistic Print Queue Table */}
                    <div className="border border-[#E1E7E1] rounded-xl overflow-hidden">
                      <div className="bg-[#F7F8F7] px-4 py-2 border-b border-[#E1E7E1] flex items-center justify-between">
                        <span className="text-xs font-bold text-[#111111]">Active Print Queue</span>
                        <span className="text-[11px] text-[#646B65]">Real-time Auto Polling (5s)</span>
                      </div>
                      <div className="divide-y divide-[#E1E7E1] text-xs">
                        <div className="p-3 flex items-center justify-between bg-[#E8F8EC]/20">
                          <div className="space-y-0.5">
                            <span className="font-bold text-[#111111] block">Job #4829 — Annual_Report.pdf</span>
                            <span className="text-[11px] text-[#646B65]">Customer: +91 98*** · 14 Pages · Double Sided</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold text-[#008F25] bg-[#E8F8EC] border border-[#A7F3D0] flex items-center gap-1">
                              <RefreshCw className="w-3 h-3 animate-spin" /> Spooling
                            </span>
                          </div>
                        </div>

                        <div className="p-3 flex items-center justify-between bg-white">
                          <div className="space-y-0.5">
                            <span className="font-bold text-[#111111] block">Job #4828 — Project_Synopsis.pdf</span>
                            <span className="text-[11px] text-[#646B65]">Customer: +91 97*** · 4 Pages · Single Sided</span>
                          </div>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-200">
                            Queued
                          </span>
                        </div>

                        <div className="p-3 flex items-center justify-between bg-white">
                          <div className="space-y-0.5">
                            <span className="font-bold text-[#111111] block">Job #4827 — Resume_Final.pdf</span>
                            <span className="text-[11px] text-[#646B65]">Customer: +91 99*** · 2 Pages · Color</span>
                          </div>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold text-[#008F25] bg-[#E8F8EC]">
                            Completed
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 6: SMARTER VS TRADITIONAL COMPARISON                              */}
        {/* ========================================================================= */}
        <section id="comparison" className="py-16 sm:py-24 border-b border-[#E1E7E1] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-3 mb-16">
              <span className="text-xs font-bold text-[#008F25] bg-[#E8F8EC] px-3 py-1 rounded-full border border-[#A7F3D0]">
                Modernize Your Counter
              </span>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-[#111111] tracking-tight">
                Smarter Printing. Better Business.
              </h2>
              <p className="text-sm sm:text-base text-[#646B65]">
                Discover how EasyToPrint transforms traditional printing headaches into a fast, automated, and profitable operation.
              </p>
            </div>

            {/* Two-Column Comparison Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 max-w-5xl mx-auto">
              {/* Traditional Side (Neutral appearance) */}
              <div className="p-6 sm:p-8 rounded-3xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-6">
                <div className="border-b border-[#E1E7E1] pb-4">
                  <span className="text-xs font-bold text-[#646B65] uppercase tracking-wider block">
                    The Old Way
                  </span>
                  <h3 className="text-xl font-bold text-[#111111] mt-1">Traditional Printing</h3>
                  <p className="text-xs text-[#646B65] mt-1">Manual chaos, USB viruses, and lost revenue.</p>
                </div>

                <div className="space-y-4">
                  {[
                    'Manual order handling at the counter',
                    'Carry files using USB drives & infected pen drives',
                    'Explain print settings manually for every customer',
                    'Collect cash & calculate loose change at the counter',
                    'Manage printers individually with manual driver dialogs',
                    'Manually monitor print jobs and resolve printer jams'
                  ].map((item, idx) => (
                    <div key={idx} className="flex items-start gap-3 text-sm text-[#646B65]">
                      <div className="w-5 h-5 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">
                        <X className="w-3.5 h-3.5 stroke-[2.5]" />
                      </div>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* EasyToPrint Side (Brand Green highlight) */}
              <div className="p-6 sm:p-8 rounded-3xl bg-white border-2 border-[#00B32D] shadow-lg shadow-emerald-500/10 space-y-6 relative">
                <div className="border-b border-[#E1E7E1] pb-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#008F25] uppercase tracking-wider">
                      The Modern Way
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E8F8EC] text-[#008F25] text-[11px] font-bold border border-[#A7F3D0]">
                      Automated
                    </span>
                  </div>
                  <h3 className="text-xl font-bold text-[#111111] mt-1">With EasyToPrint</h3>
                  <p className="text-xs text-[#646B65] mt-1">Touch-free customer self-service and auto-printing.</p>
                </div>

                <div className="space-y-4">
                  {[
                    'Automated order processing directly to printers',
                    'QR-based file uploads from customer smartphones',
                    'Customers select print options & paper sizes themselves',
                    'Online payment integration via instant UPI (GPay/PhonePe)',
                    'Centralized multi-printer management on one screen',
                    'Organized digital print queue with live status tracking'
                  ].map((item, idx) => (
                    <div key={idx} className="flex items-start gap-3 text-sm font-semibold text-[#111111]">
                      <div className="w-5 h-5 rounded-full bg-[#E8F8EC] text-[#00B32D] flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </div>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 7: PRICING PLANS                                                  */}
        {/* ========================================================================= */}
        <section id="pricing" className="py-14 sm:py-22 border-b border-[#E1E7E1] bg-[#F7F8F7]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto space-y-3 mb-10">
              <span className="inline-block text-xs font-bold text-[#007A1F] bg-[#E8F8EC] px-3 py-1 rounded-full border border-[#A7F3D0]">
                Transparent Pricing
              </span>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-[#111111] tracking-tight">
                Transparent Print Shop Pricing Plans
              </h2>
              <p className="text-base text-[#4B554D] leading-relaxed">
                Choose a plan built for your counter volume and printer fleet. Start with a 7-day free trial on Starter and scale as your printing orders grow.
              </p>

              {/* Monthly / Yearly Billing Toggle (44px touch targets) */}
              <div className="pt-4 flex items-center justify-center">
                <div className="p-1 rounded-xl bg-white border border-[#E1E7E1] inline-flex flex-wrap justify-center items-center gap-1 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setBillingPeriod('MONTHLY')}
                    className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-bold transition-all cursor-pointer ${
                      billingPeriod === 'MONTHLY'
                        ? 'bg-[#00851B] text-white shadow-xs'
                        : 'text-[#4B554D] hover:text-[#111111]'
                    }`}
                  >
                    Monthly Billing
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingPeriod('YEARLY')}
                    className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      billingPeriod === 'YEARLY'
                        ? 'bg-[#00851B] text-white shadow-xs'
                        : 'text-[#4B554D] hover:text-[#111111]'
                    }`}
                  >
                    <span>Yearly Billing</span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#E8F8EC] text-[#007A1F]">
                      Save 17%
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Pricing Cards Responsive Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 items-stretch gap-6 max-w-7xl mx-auto">
              {displayPlans.map((plan: any, idx: number) => {
                const isRec = plan.isRecommended || plan.isPopular || idx === 1;
                const price = billingPeriod === 'YEARLY' ? plan.priceYearly : plan.priceMonthly;
                const perMonthEquiv = billingPeriod === 'YEARLY' ? Math.round(plan.priceYearly / 12) : plan.priceMonthly;

                return (
                  <div
                    key={plan.id || idx}
                    className={`min-w-0 rounded-3xl p-6 lg:p-7 flex flex-col justify-between transition-all bg-white border ${
                      isRec
                        ? 'border-2 border-[#00851B] shadow-xl shadow-emerald-600/10 relative md:scale-[1.02]'
                        : 'border-[#E1E7E1] shadow-xs hover:border-[#A7F3D0]'
                    }`}
                  >
                    {isRec && (
                      <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-[#00851B] text-white text-xs font-bold uppercase tracking-wider shadow-sm whitespace-nowrap">
                        Most Popular
                      </div>
                    )}

                    <div className="space-y-6">
                      <div>
                        <h3 className="text-xl font-bold text-[#111111]">{plan.name}</h3>
                        <p className="text-sm text-[#4B554D] mt-1 min-h-[40px] leading-relaxed">{plan.tagline}</p>
                      </div>

                      {/* Pricing Value */}
                      <div className="border-b border-[#E1E7E1] pb-5">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-3xl sm:text-4xl font-extrabold text-[#111111] tabular-nums">
                            ₹{billingPeriod === 'YEARLY' ? perMonthEquiv : price}
                          </span>
                          <span className="text-sm text-[#4B554D] font-semibold">/ month</span>
                        </div>
                        {billingPeriod === 'YEARLY' && (
                          <span className="text-xs text-[#007A1F] font-bold block mt-1">
                            Billed annually at ₹{plan.priceYearly}
                          </span>
                        )}
                      </div>

                      {/* Features List */}
                      <div className="space-y-3">
                        <span className="text-xs font-bold text-[#111111] uppercase tracking-wider block">
                          Included Features:
                        </span>
                        {(plan.features || []).map((feat: string, fIdx: number) => (
                          <div key={fIdx} className="flex items-start gap-2.5 text-sm text-[#111111]">
                            <Check className="w-4 h-4 text-[#00851B] shrink-0 mt-1 stroke-[2.2]" aria-hidden="true" />
                            <span>{feat}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* CTA Button (48px touch target) */}
                    <div className="pt-8">
                      <a
                        href="/auth/register"
                        onClick={(e) => {
                          e.preventDefault();
                          navigate('/auth/register');
                        }}
                        className={`w-full min-h-[48px] py-3 px-4 rounded-xl text-sm font-bold transition-all cursor-pointer shadow-xs flex items-center justify-center text-center ${
                          isRec
                            ? 'bg-[#00851B] hover:bg-[#006F16] text-white shadow-emerald-600/20'
                            : 'bg-[#F7F8F7] hover:bg-[#E1E7E1] text-[#111111] border border-[#CBD5CE]'
                        }`}
                      >
                        Get Started
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 7B: PRINT SHOP AUTOMATION SOLUTIONS (SEMANTIC SEO OVERVIEW)       */}
        {/* ========================================================================= */}
        <section id="solutions-overview" className="py-16 sm:py-20 border-b border-[#E1E7E1] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="max-w-3xl space-y-3">
              <span className="text-xs font-bold text-[#008F25] bg-[#E8F8EC] px-3 py-1 rounded-full border border-[#A7F3D0]">
                Print Shop Software India
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#111111] tracking-tight">
                Everything Your Print Shop Needs in One Platform
              </h2>
              <p className="text-sm sm:text-base text-[#646B65] leading-relaxed">
                EasyToPrint is purpose-built print shop management and Xerox shop automation software for Indian printing businesses, college reprography centres, stationery stores, and cyber cafes.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <article className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-3">
                <h3 className="text-lg font-bold text-[#111111]">
                  Print Shop Management Software
                </h3>
                <p className="text-xs sm:text-sm text-[#646B65] leading-relaxed">
                  Control your entire printing shop billing, custom INR rate cards, UPI payment reconciliation, and order queues from a single cloud dashboard.
                </p>
                <a
                  href="/print-shop-management-software"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/print-shop-management-software');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#008F25] hover:text-[#00B32D]"
                >
                  <span>Explore Print Shop Management Software</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>

              <article className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-3">
                <h3 className="text-lg font-bold text-[#111111]">
                  Xerox Shop Management Software
                </h3>
                <p className="text-xs sm:text-sm text-[#646B65] leading-relaxed">
                  Built for high-volume Indian Xerox and photocopy counters near colleges, courts, and offices to eliminate WhatsApp Web clutter and manual page counting.
                </p>
                <a
                  href="/xerox-shop-management-software"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/xerox-shop-management-software');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#008F25] hover:text-[#00B32D]"
                >
                  <span>Explore Xerox Shop Management Software</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>

              <article className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-3">
                <h3 className="text-lg font-bold text-[#111111]">
                  QR Code Printing Orders
                </h3>
                <p className="text-xs sm:text-sm text-[#646B65] leading-relaxed">
                  Replace WhatsApp forwarding and virus-prone USB pen drives with a counter QR standee. Customers scan, upload PDFs, preview output, and pay via UPI.
                </p>
                <a
                  href="/qr-code-printing-orders"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/qr-code-printing-orders');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#008F25] hover:text-[#00B32D]"
                >
                  <span>Explore QR Code Printing Orders</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>

              <article className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-3">
                <h3 className="text-lg font-bold text-[#111111]">
                  Online Print Order Management
                </h3>
                <p className="text-xs sm:text-sm text-[#646B65] leading-relaxed">
                  Track every walk-in and remote document order from Uploaded and Paid through Queued, Printing, and Completed with automatic pickup tokens.
                </p>
                <a
                  href="/online-print-order-management"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/online-print-order-management');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#008F25] hover:text-[#00B32D]"
                >
                  <span>Explore Online Print Order Management</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>

              <article className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-3">
                <h3 className="text-lg font-bold text-[#111111]">
                  Print Job Automation
                </h3>
                <p className="text-xs sm:text-sm text-[#646B65] leading-relaxed">
                  Route Black &amp; White jobs to laser printers and color pages to inkjet printers automatically with capability detection and jam recovery.
                </p>
                <a
                  href="/print-job-automation"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/print-job-automation');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#008F25] hover:text-[#00B32D]"
                >
                  <span>Explore Print Job Automation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>

              <article className="p-6 rounded-2xl bg-[#F7F8F7] border border-[#E1E7E1] space-y-3">
                <h3 className="text-lg font-bold text-[#111111]">
                  Windows Print Agent Software
                </h3>
                <p className="text-xs sm:text-sm text-[#646B65] leading-relaxed">
                  Connect HP, Canon, Epson, Brother, Ricoh, and Konica Minolta printers on Windows 10/11 to your cloud queue with DPAPI credential security.
                </p>
                <a
                  href="/print-agent-software"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/print-agent-software');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#008F25] hover:text-[#00B32D]"
                >
                  <span>Explore Windows Print Agent Software</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </article>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-4 text-xs font-bold text-[#008F25]">
              <a
                href="/how-it-works"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/how-it-works');
                }}
                className="inline-flex items-center gap-1.5 hover:text-[#00B32D]"
              >
                <span>How It Works</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <a
                href="/about"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/about');
                }}
                className="inline-flex items-center gap-1.5 hover:text-[#00B32D]"
              >
                <span>About EasyToPrint</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/pricing');
                }}
                className="inline-flex items-center gap-1.5 hover:text-[#00B32D]"
              >
                <span>Compare Pricing Plans</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <a
                href="/blog"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/blog');
                }}
                className="inline-flex items-center gap-1.5 hover:text-[#00B32D]"
              >
                <span>Print Shop Automation Blog</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <a
                href="/contact"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/contact');
                }}
                className="inline-flex items-center gap-1.5 hover:text-[#00B32D]"
              >
                <span>Contact Support</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* SECTION 8: INTERACTIVE FAQ ACCORDION (Eagerly rendered for SEO & zero CLS)*/}
        {/* ========================================================================= */}
        <FaqAccordion />

        {/* ========================================================================= */}
        {/* SECTION 9: FINAL CALL TO ACTION                                           */}
        {/* ========================================================================= */}
        <section id="get-started" className="py-14 sm:py-20 bg-[#111111] text-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
            <span className="inline-block px-3.5 py-1 rounded-full bg-[#00851B]/25 border border-[#00B32D]/50 text-[#7CF29B] text-xs font-bold uppercase tracking-wider">
              Ready in Minutes
            </span>
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-white tracking-tight text-balance">
              Start Automating Your Print Shop Today
            </h2>
            <p className="text-base text-slate-300 max-w-2xl mx-auto leading-relaxed">
              Generate your counter QR standee, connect your Windows printers, and accept self-service PDF and image print orders with instant UPI payments—starting with a 7-day free trial on the Starter plan.
            </p>
            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <a
                href="/auth/register"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/auth/register');
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-7 py-3.5 rounded-xl bg-[#00851B] hover:bg-[#009920] text-white text-base font-bold shadow-lg shadow-[#00851B]/30 transition-all cursor-pointer"
              >
                <span>Register Your Print Shop</span>
                <ArrowRight className="w-5 h-5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => setIsQrScannerOpen(true)}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-base font-semibold transition-all cursor-pointer"
              >
                <QrCode className="w-5 h-5" aria-hidden="true" />
                <span>Try Customer QR Scanner</span>
              </button>
            </div>
          </div>
        </section>

      </div>
    </div>
  );
};
