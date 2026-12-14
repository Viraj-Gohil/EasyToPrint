import React from 'react';
import {
  QrCode,
  HelpCircle,
  Printer,
  Search,
  ArrowRight
} from 'lucide-react';

interface CustomerHowItWorksProps {
  onOpenQrScanner: () => void;
  onFindShop: () => void;
}

export const CustomerHowItWorks: React.FC<CustomerHowItWorksProps> = ({
  onOpenQrScanner,
  onFindShop
}) => {
  return (
    <div className="space-y-8">
      {/* Sub-header for Customer Flow */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5 text-left">
          <p className="text-xs font-bold uppercase tracking-wider text-[#008F25]">
            For Customers · Scan &amp; Print in Seconds
          </p>
          <h3 className="text-xl sm:text-2xl font-extrabold text-[#111111] tracking-tight">
            How Customers Print Without Queues or WhatsApp
          </h3>
        </div>
        <button
          type="button"
          onClick={onOpenQrScanner}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#00851B] hover:bg-[#006F16] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <QrCode className="w-4 h-4" aria-hidden="true" />
          <span>Try Scan QR Flow</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* 4 Green Step Showcase Cards matching Reference Layout */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
        {/* =============================================================== */}
        {/* STEP 1: SCAN THE SHOP QR                                        */}
        {/* =============================================================== */}
        <div className="rounded-2xl bg-[#00851B] text-white pt-5 px-5 pb-0 flex flex-col justify-between overflow-hidden shadow-md border border-[#006F16]">
          <div className="text-center space-y-2 mb-4">
            <span className="inline-block px-4 py-1 rounded-full bg-white text-[#007017] text-xs font-extrabold tracking-wider uppercase shadow-2xs">
              STEP 1
            </span>
            <h4 className="text-lg font-extrabold text-white tracking-tight text-balance">
              Scan the Shop QR
            </h4>
            <p className="text-sm text-white/95 leading-relaxed min-h-[56px]">
              Each EasyToPrint counter has its own unique QR &amp; 6-digit code — scan it using your mobile camera.
            </p>
          </div>

          {/* Phone Frame 1 */}
          <div className="mt-auto mx-auto w-full max-w-[244px]">
            <div className="rounded-t-[28px] bg-[#161816] p-[6px] pb-0 shadow-2xl border-2 border-[#2B302B] border-b-0">
              <div className="rounded-t-[22px] bg-white text-[#111111] overflow-hidden flex flex-col aspect-[1080/1980]">
                {/* iOS Status Bar */}
                <div className="px-3.5 pt-1.5 pb-1 flex items-center justify-between text-[9px] font-bold text-[#111111] shrink-0 bg-white">
                  <span>9:41</span>
                  <span className="w-12 h-2.5 rounded-full bg-[#111111]" />
                  <span className="flex items-center gap-1 text-[8px] font-semibold">5G</span>
                </div>

                {/* App Header matching real screenshots */}
                <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-[#E6ECE6] bg-white shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-[#E8F8EC] border border-[#CBEBD0] text-[#00A61C] flex items-center justify-center shrink-0">
                      <Printer className="w-2.5 h-2.5" />
                    </span>
                    <div className="leading-tight truncate">
                      <div className="text-[8.5px] font-bold text-[#111111] truncate">
                        Viraj Xerox &amp; Print Center
                      </div>
                      <div className="text-[7px] text-[#646B65] truncate">EasyToPrint</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#E8F8EC] border border-[#A7F3D0] text-[#008F25] text-[7.5px] font-semibold">
                      <Search className="w-2 h-2" />
                      <span>Track</span>
                    </span>
                    <span className="w-4 h-4 rounded-full border border-[#E1E7E1] flex items-center justify-center text-[#555]">
                      <HelpCircle className="w-2.5 h-2.5" />
                    </span>
                  </div>
                </div>

                {/* QR Scanner Viewfinder */}
                <div className="flex-1 p-3 flex flex-col items-center justify-between bg-[#F7FAF7]">
                  <div className="text-center space-y-1 pt-0.5">
                    <div className="text-[11px] font-extrabold text-[#111111]">
                      Scan Shop Counter QR
                    </div>
                    <div className="text-[8px] text-[#646B65] leading-snug">
                      Point your camera at the counter QR standee to open the shop instantly.
                    </div>
                  </div>

                  <div className="relative w-32 h-32 p-2.5 bg-white rounded-2xl border border-[#E1E7E1] flex items-center justify-center shadow-xs my-auto">
                    {/* 4 Green Viewfinder Brackets */}
                    <span className="absolute -top-1 -left-1 w-4.5 h-4.5 border-t-[3px] border-l-[3px] border-[#00A61C] rounded-tl-md" />
                    <span className="absolute -top-1 -right-1 w-4.5 h-4.5 border-t-[3px] border-r-[3px] border-[#00A61C] rounded-tr-md" />
                    <span className="absolute -bottom-1 -left-1 w-4.5 h-4.5 border-b-[3px] border-l-[3px] border-[#00A61C] rounded-bl-md" />
                    <span className="absolute -bottom-1 -right-1 w-4.5 h-4.5 border-b-[3px] border-r-[3px] border-[#00A61C] rounded-br-md" />

                    {/* Crisp SVG QR Illustration */}
                    <svg
                      viewBox="0 0 36 36"
                      className="w-full h-full text-[#111111]"
                      aria-label="Shop QR Code Preview"
                    >
                      <rect x="2" y="2" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" />
                      <rect x="5" y="5" width="4" height="4" fill="currentColor" />
                      <rect x="24" y="2" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" />
                      <rect x="27" y="5" width="4" height="4" fill="currentColor" />
                      <rect x="2" y="24" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" />
                      <rect x="5" y="27" width="4" height="4" fill="currentColor" />
                      <path
                        d="M15 3h2v4h-2zm4 0h2v2h-2zm-4 6h4v2h-4zm6-3h2v6h-2zM3 15h4v2H3zm6 0h2v4H9zm4 0h4v2h-4zm6 0h2v2h-2zm4 0h4v4h-4zm6 0h4v2h-4zM15 19h4v4h-4zm6 2h2v4h-2zm4-2h4v2h-4zm6 2h2v6h-2zM15 26h2v4h-2zm4 2h4v2h-4zm6 0h2v6h-2zm-10 4h4v2h-4zm12 0h4v2h-4z"
                        fill="currentColor"
                      />
                    </svg>
                  </div>

                  <button
                    type="button"
                    onClick={onOpenQrScanner}
                    className="w-full min-h-[40px] py-2 rounded-xl bg-[#00851B] hover:bg-[#006F16] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Scan QR</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =============================================================== */}
        {/* STEP 2: UPLOAD YOUR DOCUMENT                                    */}
        {/* =============================================================== */}
        <div className="rounded-2xl bg-[#00851B] text-white pt-5 px-5 pb-0 flex flex-col justify-between overflow-hidden shadow-md border border-[#006F16]">
          <div className="text-center space-y-2 mb-4">
            <span className="inline-block px-4 py-1 rounded-full bg-white text-[#007017] text-xs font-extrabold tracking-wider uppercase shadow-2xs">
              STEP 2
            </span>
            <h4 className="text-lg font-extrabold text-white tracking-tight text-balance">
              Upload Your Document
            </h4>
            <p className="text-sm text-white/95 leading-relaxed min-h-[56px]">
              Choose your required PDF, JPG, or PNG files from your phone or laptop. No account or app required.
            </p>
          </div>

          {/* Phone Frame 2: Uploaded Step 1 (Upload) Screenshot */}
          <div className="mt-auto mx-auto w-full max-w-[244px]">
            <div
              onClick={onFindShop}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onFindShop();
              }}
              className="rounded-t-[28px] bg-[#161816] p-[6px] pb-0 shadow-2xl border-2 border-[#2B302B] border-b-0 cursor-pointer group"
            >
              <div className="rounded-t-[22px] bg-white text-[#111111] overflow-hidden flex flex-col aspect-[1080/1980]">
                {/* iOS Status Bar */}
                <div className="px-3.5 pt-1.5 pb-1 flex items-center justify-between text-[9px] font-bold text-[#111111] shrink-0 bg-white">
                  <span>9:41</span>
                  <span className="w-12 h-2.5 rounded-full bg-[#111111]" />
                  <span className="flex items-center gap-1 text-[8px] font-semibold">5G</span>
                </div>

                <picture className="w-full flex-1 min-h-0 flex items-start justify-center bg-white pb-1">
                  <source
                    type="image/webp"
                    srcSet="/assets/optimized/step-upload-280.webp 280w, /assets/optimized/step-upload-480.webp 480w"
                    sizes="244px"
                  />
                  <img
                    src="/assets/optimized/step-upload-480.jpg"
                    alt="Step 2: Upload Your PDF or Image Document on EasyToPrint Mobile Portal"
                    width={480}
                    height={939}
                    loading="lazy"
                    decoding="async"
                    fetchPriority="low"
                    className="w-full h-full object-contain object-top select-none group-hover:scale-[1.01] transition-transform duration-300"
                  />
                </picture>
              </div>
            </div>
          </div>
        </div>

        {/* =============================================================== */}
        {/* STEP 3: SET PRINT PREFERENCE                                    */}
        {/* =============================================================== */}
        <div className="rounded-2xl bg-[#00851B] text-white pt-5 px-5 pb-0 flex flex-col justify-between overflow-hidden shadow-md border border-[#006F16]">
          <div className="text-center space-y-2 mb-4">
            <span className="inline-block px-4 py-1 rounded-full bg-white text-[#007017] text-xs font-extrabold tracking-wider uppercase shadow-2xs">
              STEP 3
            </span>
            <h4 className="text-lg font-extrabold text-white tracking-tight text-balance">
              Set Print Preference
            </h4>
            <p className="text-sm text-white/95 leading-relaxed min-h-[56px]">
              Review &amp; customize copies, B&amp;W or Color, paper size, single/double-sided &amp; orientation with live price calculation.
            </p>
          </div>

          {/* Phone Frame 3: Uploaded Step 2 (Review) Screenshot */}
          <div className="mt-auto mx-auto w-full max-w-[244px]">
            <div
              onClick={onFindShop}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onFindShop();
              }}
              className="rounded-t-[28px] bg-[#161816] p-[6px] pb-0 shadow-2xl border-2 border-[#2B302B] border-b-0 cursor-pointer group"
            >
              <div className="rounded-t-[22px] bg-white text-[#111111] overflow-hidden flex flex-col aspect-[1080/1980]">
                {/* iOS Status Bar */}
                <div className="px-3.5 pt-1.5 pb-1 flex items-center justify-between text-[9px] font-bold text-[#111111] shrink-0 bg-white">
                  <span>9:41</span>
                  <span className="w-12 h-2.5 rounded-full bg-[#111111]" />
                  <span className="flex items-center gap-1 text-[8px] font-semibold">5G</span>
                </div>

                <picture className="w-full flex-1 min-h-0 flex items-start justify-center bg-white pb-1">
                  <source
                    type="image/webp"
                    srcSet="/assets/optimized/step-preferences-280.webp 280w, /assets/optimized/step-preferences-480.webp 480w"
                    sizes="244px"
                  />
                  <img
                    src="/assets/optimized/step-preferences-480.jpg"
                    alt="Step 3: Review and Set Print Preferences on EasyToPrint"
                    width={480}
                    height={922}
                    loading="lazy"
                    decoding="async"
                    fetchPriority="low"
                    className="w-full h-full object-contain object-top select-none group-hover:scale-[1.01] transition-transform duration-300"
                  />
                </picture>
              </div>
            </div>
          </div>
        </div>

        {/* =============================================================== */}
        {/* STEP 4: PAY & COLLECT INSTANTLY                                 */}
        {/* =============================================================== */}
        <div className="rounded-2xl bg-[#00851B] text-white pt-5 px-5 pb-0 flex flex-col justify-between overflow-hidden shadow-md border border-[#006F16]">
          <div className="text-center space-y-2 mb-4">
            <span className="inline-block px-4 py-1 rounded-full bg-white text-[#007017] text-xs font-extrabold tracking-wider uppercase shadow-2xs">
              STEP 4
            </span>
            <h4 className="text-lg font-extrabold text-white tracking-tight text-balance">
              Pay &amp; Collect Instantly
            </h4>
            <p className="text-sm text-white/95 leading-relaxed min-h-[56px]">
              Pay securely via UPI or card — printing starts automatically on the shop counter printer with live tracking.
            </p>
          </div>

          {/* Phone Frame 4: Uploaded Step 3 (Pay) Screenshot */}
          <div className="mt-auto mx-auto w-full max-w-[244px]">
            <div
              onClick={onFindShop}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onFindShop();
              }}
              className="rounded-t-[28px] bg-[#161816] p-[6px] pb-0 shadow-2xl border-2 border-[#2B302B] border-b-0 cursor-pointer group"
            >
              <div className="rounded-t-[22px] bg-white text-[#111111] overflow-hidden flex flex-col aspect-[1080/1980]">
                {/* iOS Status Bar */}
                <div className="px-3.5 pt-1.5 pb-1 flex items-center justify-between text-[9px] font-bold text-[#111111] shrink-0 bg-white">
                  <span>9:41</span>
                  <span className="w-12 h-2.5 rounded-full bg-[#111111]" />
                  <span className="flex items-center gap-1 text-[8px] font-semibold">5G</span>
                </div>

                <picture className="w-full flex-1 min-h-0 flex items-start justify-center bg-white pb-1">
                  <source
                    type="image/webp"
                    srcSet="/assets/optimized/step-payment-280.webp 280w, /assets/optimized/step-payment-480.webp 480w"
                    sizes="244px"
                  />
                  <img
                    src="/assets/optimized/step-payment-480.jpg"
                    alt="Step 4: Complete UPI Payment and Track Print Status on EasyToPrint"
                    width={480}
                    height={937}
                    loading="lazy"
                    decoding="async"
                    fetchPriority="low"
                    className="w-full h-full object-contain object-top select-none group-hover:scale-[1.01] transition-transform duration-300"
                  />
                </picture>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

