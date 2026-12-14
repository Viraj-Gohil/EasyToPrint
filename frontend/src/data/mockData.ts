import {
  Shop,
  SaasPlan,
  Subscription,
  PrinterDevice,
  ElectronAgent,
  PrintJob,
  Transaction,
  PricingRule,
  AuditLog,
  AdminRazorpaySettings,
  SupportTicket,
  SupportSettings,
  PlatformPolicies
} from '../types';

export const INITIAL_ADMIN_RAZORPAY_SETTINGS: AdminRazorpaySettings = {
  enabled: true,
  isTestMode: false,
  keyId: '',
  keySecret: '',
  webhookSecret: '',
  currency: 'INR',
  platformFeePercent: 0.0,
  lastVerifiedAt: '2026-10-12T00:00:00Z'
};

export const INITIAL_PLATFORM_POLICIES: PlatformPolicies = {
  defaultFileRetentionHours: 48,
  maxAllowedUploadSizeMb: 50,
  globalRateLimitPerMin: 120,
  trialDurationDays: 14,
  trialPerShopEligibility: true,
  failedPaymentGracePeriodDays: 3,
  warningThresholdPercent: 80,
  criticalThresholdPercent: 95,
  overagePolicy: 'BLOCK_PRINTS',
  cancellationPolicy: 'END_OF_CYCLE',
  updatedAt: '2026-10-05T09:30:00Z',
  updatedBy: 'Platform Super Admin'
};

export const INITIAL_SAAS_PLANS: SaasPlan[] = [
  {
    id: 'plan_free',
    slug: 'free-starter',
    name: 'Free Starter',
    tagline: 'Ideal for getting started with touchless QR printing',
    description: 'Entry-level plan for small kiosks and single-counter xerox setups testing QR ordering.',
    priceMonthly: 0,
    priceYearly: 0,
    isFree: true,
    billingInterval: 'BOTH',
    trialDays: 0,
    taxInclusive: true,
    status: 'ACTIVE',
    isActive: true,
    displayOrder: 1,
    adminNotes: 'Default tier assigned on registration. Zero upfront commitment.',
    printLimitMonthly: 150,
    isUnlimitedPrintJobs: false,
    printerLimit: 1,
    isUnlimitedPrinters: false,
    storageLimitMb: 500,
    isUnlimitedStorage: false,
    staffLimit: 1,
    maxUploadSizeMb: 15,
    fileRetentionHours: 24,
    features: [
      '1 Connected Counter Printer',
      'Up to 150 print orders/mo',
      'Branded Tabletop QR Stand Flyer',
      'Customer Web Upload Portal',
      'Standard Per-Page Pricing Rules',
      'Instant UPI QR Settlements'
    ],
    featureEntitlements: {
      qrPrinting: true,
      multiFileUpload: false,
      automatedQueue: false,
      multiplePrinters: false,
      smartPrinterSelection: false,
      analytics: false,
      customBranding: false,
      staffManagement: false,
      apiAccess: false,
      prioritySupport: false
    },
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z'
  },
  {
    id: 'plan_starter',
    slug: 'growth-counter',
    name: 'Growth Counter',
    tagline: 'Perfect for single-counter local xerox shops',
    description: 'Designed for independent photocopy stores handling regular daily college and neighborhood footfall.',
    priceMonthly: 499,
    priceYearly: 4990,
    isFree: false,
    billingInterval: 'BOTH',
    trialDays: 14,
    taxInclusive: true,
    status: 'ACTIVE',
    isActive: true,
    displayOrder: 2,
    adminNotes: 'Most popular starter upgrade. Includes 2 printers and direct shop gateway.',
    printLimitMonthly: 1500,
    isUnlimitedPrintJobs: false,
    printerLimit: 2,
    isUnlimitedPrinters: false,
    storageLimitMb: 5000,
    isUnlimitedStorage: false,
    staffLimit: 2,
    maxUploadSizeMb: 35,
    fileRetentionHours: 48,
    features: [
      '2 Connected Counter Printers',
      'Up to 1,500 print orders/mo',
      'Direct Shop Razorpay & UPI Gateway',
      'High-Resolution QR Stand Generator',
      'Automated Queue Management',
      'Daily Revenue & Order Analytics'
    ],
    featureEntitlements: {
      qrPrinting: true,
      multiFileUpload: true,
      automatedQueue: true,
      multiplePrinters: true,
      smartPrinterSelection: false,
      analytics: true,
      customBranding: false,
      staffManagement: false,
      apiAccess: false,
      prioritySupport: false
    },
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z'
  },
  {
    id: 'plan_pro',
    slug: 'pro-xerox-hub',
    name: 'Pro Xerox Hub',
    tagline: 'Best for busy print centers near colleges & courts',
    description: 'Complete operational operating system with desktop agent spooling and multi-device routing.',
    priceMonthly: 999,
    priceYearly: 9990,
    isFree: false,
    billingInterval: 'BOTH',
    trialDays: 7,
    taxInclusive: true,
    status: 'ACTIVE',
    isActive: true,
    isPopular: true,
    displayOrder: 3,
    adminNotes: 'Core revenue driver plan. High retention among university printing centers.',
    printLimitMonthly: 8000,
    isUnlimitedPrintJobs: false,
    printerLimit: 5,
    isUnlimitedPrinters: false,
    storageLimitMb: 25000,
    isUnlimitedStorage: false,
    staffLimit: 5,
    maxUploadSizeMb: 50,
    fileRetentionHours: 72,
    features: [
      'Up to 5 Connected Printers',
      'Up to 8,000 print orders/mo',
      'Electron Print Agent Auto-Spooling',
      'Direct Razorpay / UPI Instant Payouts',
      'Custom Paper, Duplex & Color Rules',
      'Detailed Daily Analytics & Peak Hours',
      'Priority Support'
    ],
    featureEntitlements: {
      qrPrinting: true,
      multiFileUpload: true,
      automatedQueue: true,
      multiplePrinters: true,
      smartPrinterSelection: true,
      analytics: true,
      customBranding: true,
      staffManagement: true,
      apiAccess: false,
      prioritySupport: true
    },
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z'
  },
  {
    id: 'plan_enterprise',
    slug: 'commercial-enterprise',
    name: 'Commercial Enterprise',
    tagline: 'For high-volume multi-floor xerox networks',
    description: 'Enterprise plan for multi-counter complexes, institutional contractors, and commercial graphics hubs.',
    priceMonthly: 2499,
    priceYearly: 24990,
    isFree: false,
    billingInterval: 'BOTH',
    trialDays: 0,
    taxInclusive: true,
    status: 'ACTIVE',
    isActive: true,
    displayOrder: 4,
    adminNotes: 'Requires manual invoicing or high-limit card mandate. Dedicated support SLAs.',
    printLimitMonthly: 999999,
    isUnlimitedPrintJobs: true,
    printerLimit: 20,
    isUnlimitedPrinters: false,
    storageLimitMb: 100000,
    isUnlimitedStorage: true,
    staffLimit: 20,
    maxUploadSizeMb: 100,
    fileRetentionHours: 168,
    features: [
      'Up to 20 Connected Printers',
      'Unlimited print orders/mo',
      'Multi-device Print Agent Sync',
      'Multi-counter Staff Logins',
      'Custom Domain Support',
      'Dedicated Account Manager & SLA'
    ],
    featureEntitlements: {
      qrPrinting: true,
      multiFileUpload: true,
      automatedQueue: true,
      multiplePrinters: true,
      smartPrinterSelection: true,
      analytics: true,
      customBranding: true,
      staffManagement: true,
      apiAccess: true,
      prioritySupport: true
    },
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z'
  }
];

export const INITIAL_SHOPS: Shop[] = [
  {
    id: 'shop_royal_cyber',
    name: 'Royal Cyber Xerox & Studio',
    slug: 'royal-cyber-xerox',
    shopCode: '482916',
    ownerId: 'usr_owner_2',
    ownerName: 'Vikram Singh',
    ownerEmail: 'vikram.royalcyber@gmail.com',
    ownerPhone: '9819234567',
    status: 'ACTIVE',
    isOpen: true,
    planId: 'plan_starter',
    planName: 'Growth Counter',
    address: 'Plot 12, Station Road, Opp. Municipal High School',
    city: 'Surat, Gujarat',
    businessHours: '9:00 AM - 9:00 PM (Mon-Sat)',
    minimumOrder: 5,
    logoUrl: '',
    primaryColor: '#7C3AED',
    createdAt: '2026-02-10T09:00:00Z',
    razorpaySettings: {
      enabled: true,
      isTestMode: false,
      keyId: 'rzp_live_RoyalCyber781',
      keySecret: 'sec_live_RoyalSecret99',
      upiId: 'royalcyber@icici',
      autoCapture: true,
      lastVerifiedAt: '2026-10-02T11:00:00Z'
    }
  },
  {
    id: 'shop_univ_campus',
    name: 'Campus Fast Prints & Documentation',
    slug: 'campus-fast-prints',
    shopCode: '731205',
    ownerId: 'usr_owner_3',
    ownerName: 'Sunita Sharma',
    ownerEmail: 'sunita.campusprints@gmail.com',
    ownerPhone: '9845098765',
    status: 'ACTIVE',
    planId: 'plan_enterprise',
    planName: 'Commercial Enterprise',
    address: 'Block B, Technology Park, South Campus',
    city: 'Bengaluru, Karnataka',
    businessHours: '8:00 AM - 10:00 PM (Daily)',
    minimumOrder: 10,
    logoUrl: '',
    primaryColor: '#059669',
    createdAt: '2026-03-01T07:30:00Z',
    razorpaySettings: {
      enabled: true,
      isTestMode: false,
      keyId: 'rzp_live_CampusFast882',
      keySecret: 'sec_live_CampusFastKey32',
      upiId: 'campusprints@hdfcbank',
      autoCapture: true,
      lastVerifiedAt: '2026-10-06T14:20:00Z'
    }
  },
  {
    id: 'shop_quickdoc',
    name: 'QuickDoc Xerox Point',
    slug: 'quickdoc-xerox',
    shopCode: '905184',
    ownerId: 'usr_owner_4',
    ownerName: 'Anil Deshmukh',
    ownerEmail: 'anil.quickdoc@gmail.com',
    ownerPhone: '9833451234',
    status: 'ACTIVE',
    planId: 'plan_free',
    planName: 'Free Starter',
    address: 'Shop 2, Court Complex Arcade',
    city: 'Pune, Maharashtra',
    businessHours: '10:00 AM - 6:00 PM (Mon-Fri)',
    minimumOrder: 2,
    logoUrl: '',
    primaryColor: '#D97706',
    createdAt: '2026-08-15T10:00:00Z',
    razorpaySettings: {
      enabled: false,
      isTestMode: true,
      keyId: '',
      keySecret: ''
    }
  },
  {
    id: 'shop_metro_photo',
    name: 'Metro Photocopy & Lamination',
    slug: 'metro-photocopy',
    ownerId: 'usr_owner_5',
    ownerName: 'Karthik Rao',
    ownerEmail: 'karthik.metroprint@gmail.com',
    ownerPhone: '9880123456',
    status: 'ACTIVE',
    planId: 'plan_pro',
    planName: 'Pro Xerox Hub',
    address: 'Metro Pillar 142, MG Road Junction',
    city: 'Hyderabad, Telangana',
    businessHours: '8:30 AM - 9:00 PM (Mon-Sat)',
    minimumOrder: 5,
    logoUrl: '',
    primaryColor: '#DC2626',
    createdAt: '2026-04-12T11:00:00Z',
    razorpaySettings: {
      enabled: true,
      isTestMode: false,
      keyId: 'rzp_live_MetroPhoto45',
      keySecret: 'sec_live_MetroKey90',
      upiId: 'metrocopy@sbi',
      autoCapture: true,
      lastVerifiedAt: '2026-09-28T09:00:00Z'
    }
  },
  {
    id: 'shop_apex_docs',
    name: 'Apex Court Documentation Hub',
    slug: 'apex-court-docs',
    ownerId: 'usr_owner_6',
    ownerName: 'Manish Verma',
    ownerEmail: 'manish.apexdocs@gmail.com',
    ownerPhone: '9811223344',
    status: 'ACTIVE',
    planId: 'plan_starter',
    planName: 'Growth Counter',
    address: 'Gate 2, High Court Advocates Annexe',
    city: 'New Delhi, Delhi',
    businessHours: '9:00 AM - 7:00 PM (Mon-Sat)',
    minimumOrder: 5,
    logoUrl: '',
    primaryColor: '#4F46E5',
    createdAt: '2026-09-25T12:00:00Z',
    razorpaySettings: {
      enabled: true,
      isTestMode: true,
      keyId: 'rzp_test_ApexDocs772',
      keySecret: 'sec_test_ApexSec88',
      upiId: 'apexdocs@axisbank',
      autoCapture: true
    }
  }
];

export const INITIAL_SUBSCRIPTIONS: Subscription[] = [
  {
    id: 'sub_rcx_01',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    planId: 'plan_pro',
    planName: 'Pro Xerox Hub',
    status: 'ACTIVE',
    billingPeriod: 'MONTHLY',
    amount: 999,
    amountPaid: 999,
    currency: 'INR',
    currentPeriodStart: '2026-10-01T00:00:00Z',
    currentPeriodEnd: '2026-11-01T00:00:00Z',
    jobsUsedThisMonth: 1240,
    storageUsedMb: 1860,
    devicesUsed: 3,
    staffUsed: 2,
    paymentId: 'pay_sub_rcx_oct26',
    paymentStatus: 'PAID',
    autoRenew: true,
    createdAt: '2026-01-15T08:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z'
  },
  {
    id: 'sub_rcx_02',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    planId: 'plan_starter',
    planName: 'Growth Counter',
    status: 'ACTIVE',
    billingPeriod: 'YEARLY',
    amount: 4990,
    amountPaid: 4990,
    currency: 'INR',
    currentPeriodStart: '2026-02-10T00:00:00Z',
    currentPeriodEnd: '2027-02-10T00:00:00Z',
    jobsUsedThisMonth: 890,
    storageUsedMb: 1335,
    devicesUsed: 2,
    staffUsed: 1,
    paymentId: 'pay_sub_rcx_yr26',
    paymentStatus: 'PAID',
    autoRenew: true,
    createdAt: '2026-02-10T09:00:00Z',
    updatedAt: '2026-02-10T09:00:00Z'
  },
  {
    id: 'sub_cfp_03',
    shopId: 'shop_univ_campus',
    shopName: 'Campus Fast Prints & Documentation',
    planId: 'plan_enterprise',
    planName: 'Commercial Enterprise',
    status: 'ACTIVE',
    billingPeriod: 'MONTHLY',
    amount: 2499,
    amountPaid: 2499,
    currency: 'INR',
    currentPeriodStart: '2026-10-01T00:00:00Z',
    currentPeriodEnd: '2026-11-01T00:00:00Z',
    jobsUsedThisMonth: 14200,
    storageUsedMb: 21300,
    devicesUsed: 8,
    staffUsed: 6,
    paymentId: 'pay_sub_cfp_oct26',
    paymentStatus: 'PAID',
    autoRenew: true,
    createdAt: '2026-03-01T07:30:00Z',
    updatedAt: '2026-10-01T00:00:00Z'
  },
  {
    id: 'sub_qdx_04',
    shopId: 'shop_quickdoc',
    shopName: 'QuickDoc Xerox Point',
    planId: 'plan_free',
    planName: 'Free Starter',
    status: 'ACTIVE',
    billingPeriod: 'MONTHLY',
    amount: 0,
    amountPaid: 0,
    currency: 'INR',
    currentPeriodStart: '2026-10-01T00:00:00Z',
    currentPeriodEnd: '2026-11-01T00:00:00Z',
    jobsUsedThisMonth: 84,
    storageUsedMb: 126,
    devicesUsed: 1,
    staffUsed: 1,
    paymentStatus: 'PAID',
    autoRenew: true,
    createdAt: '2026-08-15T10:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z'
  },
  {
    id: 'sub_mpl_05',
    shopId: 'shop_metro_photo',
    shopName: 'Metro Photocopy & Lamination',
    planId: 'plan_pro',
    planName: 'Pro Xerox Hub',
    status: 'PAST_DUE',
    billingPeriod: 'MONTHLY',
    amount: 999,
    amountPaid: 0,
    currency: 'INR',
    currentPeriodStart: '2026-09-01T00:00:00Z',
    currentPeriodEnd: '2026-10-01T00:00:00Z', // Expired/Past Due
    jobsUsedThisMonth: 4120,
    storageUsedMb: 6180,
    devicesUsed: 4,
    staffUsed: 3,
    paymentId: 'pay_sub_fail_998',
    paymentStatus: 'FAILED',
    autoRenew: false,
    createdAt: '2026-04-12T11:00:00Z',
    updatedAt: '2026-10-02T00:00:00Z'
  },
  {
    id: 'sub_acd_06',
    shopId: 'shop_apex_docs',
    shopName: 'Apex Court Documentation Hub',
    planId: 'plan_starter',
    planName: 'Growth Counter',
    status: 'TRIAL',
    billingPeriod: 'MONTHLY',
    amount: 499,
    amountPaid: 0,
    currency: 'INR',
    currentPeriodStart: '2026-09-28T00:00:00Z',
    currentPeriodEnd: '2026-10-12T00:00:00Z', // In 14-day trial
    jobsUsedThisMonth: 215,
    storageUsedMb: 322,
    devicesUsed: 1,
    staffUsed: 1,
    paymentStatus: 'PENDING',
    autoRenew: true,
    createdAt: '2026-09-28T12:00:00Z',
    updatedAt: '2026-09-28T12:00:00Z'
  }
];

export const INITIAL_PRICING_RULES: PricingRule[] = [
  { id: 'pr_1', shopId: 'shop_royal_cyber', paperSize: 'A4', color: 'BW', sides: 'SINGLE', pricePerPage: 2.0, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_2', shopId: 'shop_royal_cyber', paperSize: 'A4', color: 'BW', sides: 'DOUBLE', pricePerPage: 1.5, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_3', shopId: 'shop_royal_cyber', paperSize: 'A4', color: 'COLOR', sides: 'SINGLE', pricePerPage: 10.0, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_4', shopId: 'shop_royal_cyber', paperSize: 'A4', color: 'COLOR', sides: 'DOUBLE', pricePerPage: 8.0, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_5', shopId: 'shop_royal_cyber', paperSize: 'A3', color: 'BW', sides: 'SINGLE', pricePerPage: 6.0, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_6', shopId: 'shop_royal_cyber', paperSize: 'A3', color: 'COLOR', sides: 'SINGLE', pricePerPage: 20.0, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_7', shopId: 'shop_royal_cyber', paperSize: 'A5', color: 'BW', sides: 'SINGLE', pricePerPage: 1.5, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_8', shopId: 'shop_royal_cyber', paperSize: 'Letter', color: 'BW', sides: 'SINGLE', pricePerPage: 2.0, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_9', shopId: 'shop_royal_cyber', paperSize: 'Legal', color: 'BW', sides: 'SINGLE', pricePerPage: 3.0, currency: 'INR', isActive: true, createdAt: '2026-01-15T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 'pr_10', shopId: 'shop_royal_cyber', paperSize: 'Photo 4x6', customWidth: 4, customHeight: 6, unit: 'inch', color: 'COLOR', sides: 'SINGLE', pricePerPage: 15.0, currency: 'INR', isActive: true, createdAt: '2026-02-01T08:00:00Z', updatedAt: '2026-10-01T10:00:00Z' }
];

export const INITIAL_PRINTERS: PrinterDevice[] = [
  {
    id: 'prn_1',
    shopId: 'shop_royal_cyber',
    deviceId: 'DEV-WIN-COUNTER-1',
    name: 'HP LaserJet Pro M404dn (Counter 1)',
    model: 'HP LaserJet Pro M404dn',
    status: 'ONLINE',
    capabilities: {
      paperSizes: ['A4', 'Legal', 'Letter'],
      supportsColor: false,
      supportsDuplex: true,
      color: false,
      duplex: true
    },
    priority: 1,
    isEnabled: true,
    lastSeen: 'Online',
    createdAt: '2026-01-15T08:00:00Z'
  },
  {
    id: 'prn_2',
    shopId: 'shop_royal_cyber',
    deviceId: 'DEV-WIN-COUNTER-1',
    name: 'Canon imageRUNNER 2625i (Heavy-Duty Xerox)',
    model: 'Canon imageRUNNER 2625i',
    status: 'ONLINE',
    capabilities: {
      paperSizes: ['A4', 'A3', 'Legal'],
      supportsColor: false,
      supportsDuplex: true,
      color: false,
      duplex: true
    },
    priority: 2,
    isEnabled: true,
    lastSeen: 'Online',
    createdAt: '2026-01-15T08:00:00Z'
  },
  {
    id: 'prn_3',
    shopId: 'shop_royal_cyber',
    deviceId: 'DEV-WIN-COUNTER-1',
    name: 'Epson EcoTank L8180 (Color Printing)',
    model: 'Epson EcoTank L8180',
    status: 'ONLINE',
    capabilities: {
      paperSizes: ['A4', 'A3', 'Letter', 'A5'],
      supportsColor: true,
      supportsDuplex: true,
      color: true,
      duplex: true
    },
    priority: 3,
    isEnabled: true,
    lastSeen: 'Online',
    createdAt: '2026-01-15T08:00:00Z'
  }
];

export const INITIAL_AGENTS: ElectronAgent[] = [
  {
    id: 'agent_rcx_1',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    deviceName: 'DESKTOP-ROYAL-01',
    version: 'v1.4.2',
    agentVersion: 'v1.4.2',
    status: 'OFFLINE',
    lastSeen: 'Not connected',
    connectedPrintersCount: 0,
    printerCount: 0,
    authToken: 'agt_tok_royal_cyber_counter_master_2026',
    apiToken: 'agt_tok_royal_cyber_counter_master_2026',
    createdAt: '2026-01-15T08:00:00Z'
  }
];

export const INITIAL_USERS: Array<{
  id: string;
  email: string;
  fullName: string;
  role: 'SHOP_OWNER';
  phone: string;
  shopId: string;
  createdAt: string;
}> = [];

export const INITIAL_PRINT_JOBS: PrintJob[] = [
  {
    id: 'pj_8821',
    orderCode: 'ORD-8821',
    trackingToken: 'TRK-RCX-8821',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    customerName: 'Pooja Dave',
    customerPhone: '9825123456',
    customerEmail: 'pooja.dave@gmail.com',
    files: [
      {
        id: 'file_1',
        fileName: 'Engineering_Design_Project_Report.pdf',
        fileSize: 4500000,
        fileType: 'application/pdf',
        estimatedPages: 42,
        paperSize: 'A4',
        color: 'BW',
        sides: 'DOUBLE',
        orientation: 'PORTRAIT',
        copies: 2,
        pageSelection: 'ALL',
        pagesPerSheet: 1,
        unitPrice: 1.5,
        totalPrice: 126
      }
    ],
    totalAmount: 126,
    fileStatus: 'VERIFIED',
    paymentStatus: 'SUCCESS',
    printStatus: 'COMPLETED',
    paymentMethod: 'UPI QR',
    paymentId: 'pay_upi_sgx_8821',
    assignedPrinterId: 'prn_1',
    assignedPrinterName: 'HP LaserJet Pro M404dn (Counter 1)',
    notes: 'Urgent university thesis submission',
    createdAt: '2026-10-07T08:30:00Z',
    updatedAt: '2026-10-07T08:35:00Z',
    expiresAt: '2026-10-09T08:30:00Z'
  },
  {
    id: 'pj_8822',
    orderCode: 'ORD-8822',
    trackingToken: 'TRK-RCX-8822',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    customerName: 'Sanjay Verma',
    customerPhone: '9879012345',
    customerEmail: 'sanjay.v@gmail.com',
    files: [
      {
        id: 'file_2',
        fileName: 'Aadhaar_Pan_Color_Identity.pdf',
        fileSize: 1200000,
        fileType: 'application/pdf',
        estimatedPages: 4,
        paperSize: 'A4',
        color: 'COLOR',
        sides: 'SINGLE',
        orientation: 'PORTRAIT',
        copies: 3,
        pageSelection: 'ALL',
        pagesPerSheet: 1,
        unitPrice: 10,
        totalPrice: 120
      }
    ],
    totalAmount: 120,
    fileStatus: 'VERIFIED',
    paymentStatus: 'SUCCESS',
    printStatus: 'COMPLETED',
    paymentMethod: 'UPI QR',
    paymentId: 'pay_upi_rcx_8822',
    assignedPrinterId: 'prn_3',
    assignedPrinterName: 'Epson EcoTank L8180 (Color Printing)',
    createdAt: '2026-10-07T09:15:00Z',
    updatedAt: '2026-10-07T09:20:00Z',
    expiresAt: '2026-10-09T09:15:00Z'
  },
  {
    id: 'pj_8823',
    orderCode: 'ORD-8823',
    trackingToken: 'TRK-CFP-8823',
    shopId: 'shop_univ_campus',
    shopName: 'Campus Fast Prints & Documentation',
    customerName: 'Kavita Nair',
    customerPhone: '9845012345',
    customerEmail: 'kavita.nair@iisc.ac.in',
    files: [
      {
        id: 'file_3',
        fileName: 'Quantum_Computing_Lecture_Notes.pdf',
        fileSize: 8900000,
        fileType: 'application/pdf',
        estimatedPages: 88,
        paperSize: 'A4',
        color: 'BW',
        sides: 'DOUBLE',
        orientation: 'PORTRAIT',
        copies: 1,
        pageSelection: 'ALL',
        pagesPerSheet: 1,
        unitPrice: 1.5,
        totalPrice: 132
      }
    ],
    totalAmount: 132,
    fileStatus: 'VERIFIED',
    paymentStatus: 'SUCCESS',
    printStatus: 'COMPLETED',
    paymentMethod: 'Razorpay UPI',
    paymentId: 'pay_rzp_cfp_8823',
    createdAt: '2026-10-07T10:05:00Z',
    updatedAt: '2026-10-07T10:12:00Z',
    expiresAt: '2026-10-09T10:05:00Z'
  },
  {
    id: 'pj_8824',
    orderCode: 'ORD-8824',
    trackingToken: 'TRK-ACD-8824',
    shopId: 'shop_apex_docs',
    shopName: 'Apex Court Documentation Hub',
    customerName: 'Adv. Rajesh Khanna',
    customerPhone: '9811098765',
    customerEmail: 'rkhanna.law@delhicourt.in',
    files: [
      {
        id: 'file_4',
        fileName: 'Delhi_HighCourt_Petition_Set.pdf',
        fileSize: 14200000,
        fileType: 'application/pdf',
        estimatedPages: 64,
        paperSize: 'Legal',
        color: 'BW',
        sides: 'SINGLE',
        orientation: 'PORTRAIT',
        copies: 4,
        pageSelection: 'ALL',
        pagesPerSheet: 1,
        unitPrice: 3.0,
        totalPrice: 768
      }
    ],
    totalAmount: 768,
    fileStatus: 'VERIFIED',
    paymentStatus: 'SUCCESS',
    printStatus: 'COMPLETED',
    paymentMethod: 'UPI QR',
    paymentId: 'pay_upi_acd_8824',
    createdAt: '2026-10-07T11:20:00Z',
    updatedAt: '2026-10-07T11:35:00Z',
    expiresAt: '2026-10-09T11:20:00Z'
  }
];

export const INITIAL_TRANSACTIONS: Transaction[] = [
  {
    id: 'tx_8821',
    orderId: 'pj_8821',
    orderCode: 'ORD-8821',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    customerName: 'Pooja Dave',
    amount: 126,
    platformFee: 0,
    netAmount: 126,
    status: 'SUCCESS',
    paymentMethod: 'UPI QR',
    paymentGateway: 'RAZORPAY',
    gatewayPaymentId: 'pay_rzp_live_rcx8821',
    type: 'PRINT_JOB',
    createdAt: '2026-10-07T08:31:00Z'
  },
  {
    id: 'tx_8822',
    orderId: 'pj_8822',
    orderCode: 'ORD-8822',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    customerName: 'Sanjay Verma',
    amount: 120,
    platformFee: 0,
    netAmount: 120,
    status: 'SUCCESS',
    paymentMethod: 'UPI QR',
    paymentGateway: 'RAZORPAY',
    gatewayPaymentId: 'pay_rzp_live_rcx8822',
    type: 'PRINT_JOB',
    createdAt: '2026-10-07T09:16:00Z'
  },
  {
    id: 'tx_8823',
    orderId: 'pj_8823',
    orderCode: 'ORD-8823',
    shopId: 'shop_univ_campus',
    shopName: 'Campus Fast Prints & Documentation',
    customerName: 'Kavita Nair',
    amount: 132,
    platformFee: 0,
    netAmount: 132,
    status: 'SUCCESS',
    paymentMethod: 'Razorpay UPI',
    paymentGateway: 'RAZORPAY',
    gatewayPaymentId: 'pay_rzp_live_cfp8823',
    type: 'PRINT_JOB',
    createdAt: '2026-10-07T10:06:00Z'
  },
  {
    id: 'tx_8824',
    orderId: 'pj_8824',
    orderCode: 'ORD-8824',
    shopId: 'shop_apex_docs',
    shopName: 'Apex Court Documentation Hub',
    customerName: 'Adv. Rajesh Khanna',
    amount: 768,
    platformFee: 0,
    netAmount: 768,
    status: 'SUCCESS',
    paymentMethod: 'UPI QR',
    paymentGateway: 'RAZORPAY',
    gatewayPaymentId: 'pay_rzp_live_acd8824',
    type: 'PRINT_JOB',
    createdAt: '2026-10-07T11:21:00Z'
  },
  {
    id: 'tx_sub_rcx_pro',
    orderId: 'sub_rcx_01',
    orderCode: 'SUB-PRO-RCX',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    customerName: 'Vikram Singh (Shop Owner)',
    amount: 999,
    platformFee: 999,
    netAmount: 0,
    status: 'SUCCESS',
    paymentMethod: 'Corporate Card',
    paymentGateway: 'RAZORPAY',
    gatewayPaymentId: 'pay_rzp_sub_rcx_oct',
    type: 'SAAS_SUBSCRIPTION',
    createdAt: '2026-10-01T00:00:00Z'
  },
  {
    id: 'tx_sub_rcx',
    orderId: 'sub_rcx_02',
    orderCode: 'SUB-STARTER-RCX',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    customerName: 'Vikram Singh (Shop Owner)',
    amount: 4990,
    platformFee: 4990,
    netAmount: 0,
    status: 'SUCCESS',
    paymentMethod: 'NetBanking HDFC',
    paymentGateway: 'RAZORPAY',
    gatewayPaymentId: 'pay_rzp_sub_rcx_yr',
    type: 'SAAS_SUBSCRIPTION',
    createdAt: '2026-02-10T09:00:00Z'
  }
];

export const INITIAL_AUDIT_LOGS: AuditLog[] = [
  {
    id: 'log_1',
    actorId: 'usr_admin',
    actorName: 'Platform Super Admin',
    actorRole: 'ADMIN',
    action: 'SETTINGS_CONFIGURED',
    entityType: 'SETTINGS',
    entityId: 'admin_platform',
    details: 'Initialized Platform Master Architecture and Cloud Print Hub',
    createdAt: '2026-10-01T10:00:00Z'
  }
];

export const SUPPORT_ADMIN_USERS = [
  { id: 'usr_admin', name: 'Platform Super Admin', email: 'platform-ops@easytoprint.in', role: 'ADMIN' as const },
  { id: 'usr_admin_ops', name: 'Priya Nair (Operations)', email: 'priya.nair@easytoprint.in', role: 'ADMIN' as const },
  { id: 'usr_admin_tech', name: 'Arjun Mehta (Hardware Eng)', email: 'arjun.mehta@easytoprint.in', role: 'ADMIN' as const },
  { id: 'usr_admin_billing', name: 'Neha Sharma (Billing & Finance)', email: 'neha.sharma@easytoprint.in', role: 'ADMIN' as const }
];

export const INITIAL_SUPPORT_SETTINGS: SupportSettings = {
  autoAssignEnabled: true,
  defaultAssigneeId: 'usr_admin_ops',
  emailNotifications: true,
  slaPolicies: {
    CRITICAL: { responseHours: 1, resolveHours: 4 },
    HIGH: { responseHours: 2, resolveHours: 8 },
    NORMAL: { responseHours: 4, resolveHours: 24 },
    LOW: { responseHours: 8, resolveHours: 48 }
  },
  businessHoursOnly: false,
  supportEmail: 'support@printflow.io',
  escalationEmail: 'escalations@printflow.io',
  updatedAt: '2026-10-06T10:00:00Z'
};

export const INITIAL_SUPPORT_TICKETS: SupportTicket[] = [
  {
    id: 'tck_1041',
    ticketNumber: 'TCK-1041',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    subject: 'Color jobs coming out as grayscale on Canon IR 2625i',
    description: 'Whenever a customer orders color prints on our Canon imageRUNNER 2625i, the Windows Electron Agent sends the postscript spooler file in monochrome black and white. Paper size is A4. Please help us configure the color driver mapping.',
    category: 'PRINTING_ISSUE',
    priority: 'HIGH',
    status: 'IN_PROGRESS',
    assignedAdminId: 'usr_admin_tech',
    assignedAdminName: 'Arjun Mehta (Hardware Eng)',
    assignedAdminEmail: 'arjun.mehta@printflow.io',
    relatedJobId: 'PJ-8821',
    tags: ['canon', 'color-driver', 'agent-v2'],
    firstResponseAt: '2026-10-07T09:00:00Z',
    slaFirstResponseDeadline: '2026-10-07T10:15:00Z',
    slaResolutionDeadline: '2026-10-07T16:15:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-07T08:15:00Z',
    updatedAt: '2026-10-07T10:30:00Z',
    messages: [
      {
        id: 'msg_101',
        ticketId: 'tck_1041',
        senderId: 'usr_owner_2',
        senderName: 'Vikram Singh (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'Whenever a customer orders color prints on our Canon imageRUNNER 2625i, the Windows Electron Agent sends the postscript spooler file in monochrome black and white. Paper size is A4. Please help us configure the color driver mapping.',
        isInternalNote: false,
        createdAt: '2026-10-07T08:15:00Z'
      },
      {
        id: 'msg_102',
        ticketId: 'tck_1041',
        senderId: 'usr_admin_tech',
        senderName: 'Arjun Mehta (Hardware Eng)',
        senderRole: 'ADMIN',
        message: 'Hello Vikram, could you verify if the Canon driver installed under Windows Devices & Printers is using Canon Generic Plus PCL6 or PS3? EasyToPrint Agent v2.4 requires PostScript 3 emulation to pass RGB CMYK color streams directly.',
        isInternalNote: false,
        createdAt: '2026-10-07T09:00:00Z'
      },
      {
        id: 'msg_103',
        ticketId: 'tck_1041',
        senderId: 'usr_admin_tech',
        senderName: 'Arjun Mehta (Hardware Eng)',
        senderRole: 'ADMIN',
        message: 'Internal Note: Spooler command is passing /ColorMode 1 instead of /ColorMode 2 because device capability reported color: false in printer metadata. Needs driver switch.',
        isInternalNote: true,
        createdAt: '2026-10-07T09:05:00Z'
      },
      {
        id: 'msg_104',
        ticketId: 'tck_1041',
        senderId: 'usr_owner_2',
        senderName: 'Vikram Singh (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'We installed the PS3 driver and restarted EasyToPrint Agent. The test page printed in full color! But checking with our student customer orders now.',
        isInternalNote: false,
        createdAt: '2026-10-07T10:30:00Z'
      }
    ],
    history: [
      {
        id: 'hist_101',
        ticketId: 'tck_1041',
        actorId: 'usr_owner_2',
        actorName: 'Vikram Singh',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'HIGH Priority',
        createdAt: '2026-10-07T08:15:00Z'
      },
      {
        id: 'hist_102',
        ticketId: 'tck_1041',
        actorId: 'usr_admin',
        actorName: 'Platform Super Admin',
        actorRole: 'ADMIN',
        action: 'ASSIGNED',
        previousValue: 'Unassigned',
        newValue: 'Arjun Mehta (Hardware Eng)',
        createdAt: '2026-10-07T08:30:00Z'
      },
      {
        id: 'hist_103',
        ticketId: 'tck_1041',
        actorId: 'usr_admin_tech',
        actorName: 'Arjun Mehta',
        actorRole: 'ADMIN',
        action: 'STATUS_CHANGED',
        previousValue: 'OPEN',
        newValue: 'IN_PROGRESS',
        createdAt: '2026-10-07T09:00:00Z'
      }
    ]
  },
  {
    id: 'tck_1042',
    ticketNumber: 'TCK-1042',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    subject: 'Customer charged twice via UPI QR for order PJ-9142',
    description: 'A student scanned our counter QR and paid ₹85 twice due to a bank timeout on Google Pay. The order registered once on the queue. Transaction ref pay_rcx_upi_9142. Kindly process refund of the duplicate ₹85.',
    category: 'PAYMENT_REFUND',
    priority: 'CRITICAL',
    status: 'WAITING_SHOP',
    assignedAdminId: 'usr_admin_billing',
    assignedAdminName: 'Neha Sharma (Billing & Finance)',
    assignedAdminEmail: 'neha.sharma@printflow.io',
    relatedJobId: 'PJ-9142',
    relatedPaymentId: 'pay_rcx_upi_9142',
    tags: ['refund', 'upi-duplicate', 'razorpay'],
    firstResponseAt: '2026-10-08T11:45:00Z',
    slaFirstResponseDeadline: '2026-10-08T12:20:00Z',
    slaResolutionDeadline: '2026-10-08T15:20:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-08T11:20:00Z',
    updatedAt: '2026-10-08T12:05:00Z',
    messages: [
      {
        id: 'msg_201',
        ticketId: 'tck_1042',
        senderId: 'usr_owner_2',
        senderName: 'Vikram Singh (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'A student scanned our counter QR and paid ₹85 twice due to a bank timeout on Google Pay. The order registered once on the queue. Transaction ref pay_rcx_upi_9142. Kindly process refund of the duplicate ₹85.',
        isInternalNote: false,
        createdAt: '2026-10-08T11:20:00Z'
      },
      {
        id: 'msg_202',
        ticketId: 'tck_1042',
        senderId: 'usr_admin_billing',
        senderName: 'Neha Sharma (Billing & Finance)',
        senderRole: 'ADMIN',
        message: 'Hi Vikram, I looked up the transaction on the Razorpay platform dashboard. We see payment ID pay_rcx_upi_9142_B captured at 11:22 AM. Could you confirm the customer UPI handle or last 4 digits of their bank account so we refund the correct capture?',
        isInternalNote: false,
        createdAt: '2026-10-08T11:45:00Z'
      },
      {
        id: 'msg_203',
        ticketId: 'tck_1042',
        senderId: 'usr_admin_billing',
        senderName: 'Neha Sharma (Billing & Finance)',
        senderRole: 'ADMIN',
        message: 'Internal Note: Initiated preliminary refund token rfd_platform_8819 on Razorpay test mode sandbox. Awaiting owner confirmation of customer UPI ID before live execution.',
        isInternalNote: true,
        createdAt: '2026-10-08T12:00:00Z'
      }
    ],
    history: [
      {
        id: 'hist_201',
        ticketId: 'tck_1042',
        actorId: 'usr_owner_2',
        actorName: 'Vikram Singh',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'CRITICAL Priority',
        createdAt: '2026-10-08T11:20:00Z'
      },
      {
        id: 'hist_202',
        ticketId: 'tck_1042',
        actorId: 'usr_admin',
        actorName: 'Platform Super Admin',
        actorRole: 'ADMIN',
        action: 'ASSIGNED',
        previousValue: 'Unassigned',
        newValue: 'Neha Sharma (Billing & Finance)',
        createdAt: '2026-10-08T11:30:00Z'
      },
      {
        id: 'hist_203',
        ticketId: 'tck_1042',
        actorId: 'usr_admin_billing',
        actorName: 'Neha Sharma',
        actorRole: 'ADMIN',
        action: 'STATUS_CHANGED',
        previousValue: 'OPEN',
        newValue: 'WAITING_SHOP',
        createdAt: '2026-10-08T11:45:00Z'
      }
    ]
  },
  {
    id: 'tck_1043',
    ticketNumber: 'TCK-1043',
    shopId: 'shop_metro_photo',
    shopName: 'Metro Photocopy & Lamination',
    subject: 'Subscription renewal failed & past due notice',
    description: 'Our shop card was debited for Pro Xerox Hub monthly renewal but the dashboard shows Past Due and warning banner. Need this cleared as we print over 300 jobs daily.',
    category: 'SUBSCRIPTION_BILLING',
    priority: 'HIGH',
    status: 'OPEN',
    relatedPaymentId: 'pay_sub_fail_998',
    tags: ['subscription', 'past-due', 'pro-plan'],
    slaFirstResponseDeadline: '2026-10-08T20:00:00Z',
    slaResolutionDeadline: '2026-10-09T02:00:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-08T18:00:00Z',
    updatedAt: '2026-10-08T18:00:00Z',
    messages: [
      {
        id: 'msg_301',
        ticketId: 'tck_1043',
        senderId: 'usr_owner_5',
        senderName: 'Rajesh Gupta (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'Our shop card was debited for Pro Xerox Hub monthly renewal but the dashboard shows Past Due and warning banner. Need this cleared as we print over 300 jobs daily.',
        isInternalNote: false,
        createdAt: '2026-10-08T18:00:00Z'
      }
    ],
    history: [
      {
        id: 'hist_301',
        ticketId: 'tck_1043',
        actorId: 'usr_owner_5',
        actorName: 'Rajesh Gupta',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'HIGH Priority',
        createdAt: '2026-10-08T18:00:00Z'
      }
    ]
  },
  {
    id: 'tck_1044',
    ticketNumber: 'TCK-1044',
    shopId: 'shop_univ_campus',
    shopName: 'Campus Fast Prints & Documentation',
    subject: 'Print Agent v2.4 offline on Windows 11 counter machine',
    description: 'The Electron print agent disconnected around 2:00 PM. Restarting the PC did not auto-reconnect. Queue is accumulating pending customer jobs.',
    category: 'PRINTER_OFFLINE',
    priority: 'CRITICAL',
    status: 'IN_PROGRESS',
    assignedAdminId: 'usr_admin_tech',
    assignedAdminName: 'Arjun Mehta (Hardware Eng)',
    assignedAdminEmail: 'arjun.mehta@printflow.io',
    tags: ['agent-offline', 'windows-11', 'fleet-sync'],
    firstResponseAt: '2026-10-08T14:30:00Z',
    slaFirstResponseDeadline: '2026-10-08T15:10:00Z',
    slaResolutionDeadline: '2026-10-08T18:10:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-08T14:10:00Z',
    updatedAt: '2026-10-08T14:50:00Z',
    messages: [
      {
        id: 'msg_401',
        ticketId: 'tck_1044',
        senderId: 'usr_owner_3',
        senderName: 'Sunita Sharma (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'The Electron print agent disconnected around 2:00 PM. Restarting the PC did not auto-reconnect. Queue is accumulating pending customer jobs.',
        isInternalNote: false,
        createdAt: '2026-10-08T14:10:00Z'
      },
      {
        id: 'msg_402',
        ticketId: 'tck_1044',
        senderId: 'usr_admin_tech',
        senderName: 'Arjun Mehta (Hardware Eng)',
        senderRole: 'ADMIN',
        message: 'Sunita, we reviewed the WebSocket telemetry log. The auth token was invalidated during the Windows auto-update. Please open Settings -> Print Agent in your shop dashboard and click "Regenerate Auth Token", then paste it into the tray app.',
        isInternalNote: false,
        createdAt: '2026-10-08T14:30:00Z'
      },
      {
        id: 'msg_403',
        ticketId: 'tck_1044',
        senderId: 'usr_admin_tech',
        senderName: 'Arjun Mehta (Hardware Eng)',
        senderRole: 'ADMIN',
        message: 'Internal Note: Agent fleet monitor showed TLS 1.3 certificate renegotiation failure on port 443. Keep watch for other Windows 11 23H2 systems.',
        isInternalNote: true,
        createdAt: '2026-10-08T14:45:00Z'
      }
    ],
    history: [
      {
        id: 'hist_401',
        ticketId: 'tck_1044',
        actorId: 'usr_owner_3',
        actorName: 'Sunita Sharma',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'CRITICAL Priority',
        createdAt: '2026-10-08T14:10:00Z'
      },
      {
        id: 'hist_402',
        ticketId: 'tck_1044',
        actorId: 'usr_admin',
        actorName: 'Platform Super Admin',
        actorRole: 'ADMIN',
        action: 'ASSIGNED',
        previousValue: 'Unassigned',
        newValue: 'Arjun Mehta (Hardware Eng)',
        createdAt: '2026-10-08T14:15:00Z'
      },
      {
        id: 'hist_403',
        ticketId: 'tck_1044',
        actorId: 'usr_admin_tech',
        actorName: 'Arjun Mehta',
        actorRole: 'ADMIN',
        action: 'STATUS_CHANGED',
        previousValue: 'OPEN',
        newValue: 'IN_PROGRESS',
        createdAt: '2026-10-08T14:30:00Z'
      }
    ]
  },
  {
    id: 'tck_1045',
    ticketNumber: 'TCK-1045',
    shopId: 'shop_quickdoc',
    shopName: 'QuickDoc Xerox Point',
    subject: 'Counter Stand QR Code scanning giving invalid token',
    description: 'Customers report that scanning the Counter #2 acrylic stand QR code redirects to an expired session error. Counter #1 works fine.',
    category: 'QR_CODE',
    priority: 'NORMAL',
    status: 'WAITING_INTERNAL',
    assignedAdminId: 'usr_admin_ops',
    assignedAdminName: 'Priya Nair (Operations)',
    assignedAdminEmail: 'priya.nair@printflow.io',
    tags: ['qr-code', 'counter-stand', 'token-expiry'],
    firstResponseAt: '2026-10-08T09:40:00Z',
    slaFirstResponseDeadline: '2026-10-08T13:00:00Z',
    slaResolutionDeadline: '2026-10-09T09:00:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-08T09:00:00Z',
    updatedAt: '2026-10-08T10:15:00Z',
    messages: [
      {
        id: 'msg_501',
        ticketId: 'tck_1045',
        senderId: 'usr_owner_4',
        senderName: 'Anil Deshmukh (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'Customers report that scanning the Counter #2 acrylic stand QR code redirects to an expired session error. Counter #1 works fine.',
        isInternalNote: false,
        createdAt: '2026-10-08T09:00:00Z'
      },
      {
        id: 'msg_502',
        ticketId: 'tck_1045',
        senderId: 'usr_admin_ops',
        senderName: 'Priya Nair (Operations)',
        senderRole: 'ADMIN',
        message: 'Hello Anil, we regenerated the persistent routing slug for Counter #2. You can download the refreshed vector PDF from the QR Stand generator tab.',
        isInternalNote: false,
        createdAt: '2026-10-08T09:40:00Z'
      },
      {
        id: 'msg_503',
        ticketId: 'tck_1045',
        senderId: 'usr_admin_ops',
        senderName: 'Priya Nair (Operations)',
        senderRole: 'ADMIN',
        message: 'Internal Note: Escalated to backend team to check why dynamic table QR seed was generated with 24-hour TTL instead of PERMANENT_SHOP_COUNTER mode.',
        isInternalNote: true,
        createdAt: '2026-10-08T10:15:00Z'
      }
    ],
    history: [
      {
        id: 'hist_501',
        ticketId: 'tck_1045',
        actorId: 'usr_owner_4',
        actorName: 'Anil Deshmukh',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'NORMAL Priority',
        createdAt: '2026-10-08T09:00:00Z'
      },
      {
        id: 'hist_502',
        ticketId: 'tck_1045',
        actorId: 'usr_admin',
        actorName: 'Platform Super Admin',
        actorRole: 'ADMIN',
        action: 'ASSIGNED',
        previousValue: 'Unassigned',
        newValue: 'Priya Nair (Operations)',
        createdAt: '2026-10-08T09:15:00Z'
      },
      {
        id: 'hist_503',
        ticketId: 'tck_1045',
        actorId: 'usr_admin_ops',
        actorName: 'Priya Nair',
        actorRole: 'ADMIN',
        action: 'STATUS_CHANGED',
        previousValue: 'OPEN',
        newValue: 'WAITING_INTERNAL',
        createdAt: '2026-10-08T10:15:00Z'
      }
    ]
  },
  {
    id: 'tck_1046',
    ticketNumber: 'TCK-1046',
    shopId: 'shop_apex_docs',
    shopName: 'Apex Court Documentation Hub',
    subject: '50MB legal brief PDF upload timeout',
    description: 'Client trying to upload a 48.5MB court compilation file through mobile browser. The progress bar freezes at 85% and throws a timeout error.',
    category: 'FILE_UPLOAD',
    priority: 'NORMAL',
    status: 'RESOLVED',
    assignedAdminId: 'usr_admin',
    assignedAdminName: 'Platform Super Admin',
    assignedAdminEmail: 'platform-ops@easytoprint.in',
    tags: ['upload-timeout', 'large-files', 'pdf'],
    firstResponseAt: '2026-10-06T11:45:00Z',
    resolvedAt: '2026-10-06T15:30:00Z',
    slaFirstResponseDeadline: '2026-10-06T15:00:00Z',
    slaResolutionDeadline: '2026-10-07T11:00:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-06T11:00:00Z',
    updatedAt: '2026-10-06T15:30:00Z',
    messages: [
      {
        id: 'msg_601',
        ticketId: 'tck_1046',
        senderId: 'usr_owner_6',
        senderName: 'Adv. Suresh Jadhav (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'Client trying to upload a 48.5MB court compilation file through mobile browser. The progress bar freezes at 85% and throws a timeout error.',
        isInternalNote: false,
        createdAt: '2026-10-06T11:00:00Z'
      },
      {
        id: 'msg_602',
        ticketId: 'tck_1046',
        senderId: 'usr_admin',
        senderName: 'Platform Super Admin',
        senderRole: 'ADMIN',
        message: 'Hello Suresh, we increased the client upload chunk timeout to 120 seconds and verified multipart stream support. Please have the client retry now.',
        isInternalNote: false,
        createdAt: '2026-10-06T11:45:00Z'
      },
      {
        id: 'msg_603',
        ticketId: 'tck_1046',
        senderId: 'usr_admin',
        senderName: 'Platform Super Admin',
        senderRole: 'ADMIN',
        message: 'The customer successfully uploaded the 48.5MB file and the print job PJ-7712 was processed without issue.',
        isInternalNote: false,
        createdAt: '2026-10-06T15:30:00Z'
      }
    ],
    history: [
      {
        id: 'hist_601',
        ticketId: 'tck_1046',
        actorId: 'usr_owner_6',
        actorName: 'Adv. Suresh Jadhav',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'NORMAL Priority',
        createdAt: '2026-10-06T11:00:00Z'
      },
      {
        id: 'hist_602',
        ticketId: 'tck_1046',
        actorId: 'usr_admin',
        actorName: 'Platform Super Admin',
        actorRole: 'ADMIN',
        action: 'RESOLVED',
        previousValue: 'IN_PROGRESS',
        newValue: 'RESOLVED',
        createdAt: '2026-10-06T15:30:00Z'
      }
    ]
  },
  {
    id: 'tck_1047',
    ticketNumber: 'TCK-1047',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    subject: 'Feature Request: WhatsApp notification on print job ready',
    description: 'Can we send an automated WhatsApp message to customer when their print job finishes? Many students leave their files and return 10 minutes later.',
    category: 'FEATURE_REQUEST',
    priority: 'LOW',
    status: 'CLOSED',
    assignedAdminId: 'usr_admin_ops',
    assignedAdminName: 'Priya Nair (Operations)',
    assignedAdminEmail: 'priya.nair@printflow.io',
    tags: ['whatsapp', 'feature-request', 'notifications'],
    firstResponseAt: '2026-10-03T12:00:00Z',
    resolvedAt: '2026-10-04T12:00:00Z',
    closedAt: '2026-10-04T16:00:00Z',
    slaFirstResponseDeadline: '2026-10-03T18:00:00Z',
    slaResolutionDeadline: '2026-10-05T10:00:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-03T10:00:00Z',
    updatedAt: '2026-10-04T16:00:00Z',
    messages: [
      {
        id: 'msg_701',
        ticketId: 'tck_1047',
        senderId: 'usr_owner_2',
        senderName: 'Vikram Singh (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'Can we send an automated WhatsApp message to customer when their print job finishes? Many students leave their files and return 10 minutes later.',
        isInternalNote: false,
        createdAt: '2026-10-03T10:00:00Z'
      },
      {
        id: 'msg_702',
        ticketId: 'tck_1047',
        senderId: 'usr_admin_ops',
        senderName: 'Priya Nair (Operations)',
        senderRole: 'ADMIN',
        message: 'Great suggestion Vikram! We have added WhatsApp Business Cloud API integration into our Q4 product roadmap. Closing this ticket as recorded.',
        isInternalNote: false,
        createdAt: '2026-10-03T12:00:00Z'
      }
    ],
    history: [
      {
        id: 'hist_701',
        ticketId: 'tck_1047',
        actorId: 'usr_owner_2',
        actorName: 'Vikram Singh',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'LOW Priority',
        createdAt: '2026-10-03T10:00:00Z'
      },
      {
        id: 'hist_702',
        ticketId: 'tck_1047',
        actorId: 'usr_admin_ops',
        actorName: 'Priya Nair',
        actorRole: 'ADMIN',
        action: 'CLOSED',
        previousValue: 'RESOLVED',
        newValue: 'CLOSED',
        createdAt: '2026-10-04T16:00:00Z'
      }
    ]
  },
  {
    id: 'tck_1048',
    ticketNumber: 'TCK-1048',
    shopId: 'shop_royal_cyber',
    shopName: 'Royal Cyber Xerox & Studio',
    subject: 'Staff operator unable to login to counter queue view',
    description: 'Created operator pin 4491 for counter assistant Suresh. Login screen keeps saying Invalid credentials for shop tenant.',
    category: 'ACCOUNT_LOGIN',
    priority: 'NORMAL',
    status: 'OPEN',
    tags: ['staff-login', 'operator-pin'],
    slaFirstResponseDeadline: '2026-10-08T23:30:00Z',
    slaResolutionDeadline: '2026-10-09T19:30:00Z',
    isSlaBreached: false,
    createdAt: '2026-10-08T19:30:00Z',
    updatedAt: '2026-10-08T19:30:00Z',
    messages: [
      {
        id: 'msg_801',
        ticketId: 'tck_1048',
        senderId: 'usr_owner_2',
        senderName: 'Vikram Singh (Shop Owner)',
        senderRole: 'SHOP_OWNER',
        message: 'Created operator pin 4491 for counter assistant Suresh. Login screen keeps saying Invalid credentials for shop tenant.',
        isInternalNote: false,
        createdAt: '2026-10-08T19:30:00Z'
      }
    ],
    history: [
      {
        id: 'hist_801',
        ticketId: 'tck_1048',
        actorId: 'usr_owner_2',
        actorName: 'Vikram Singh',
        actorRole: 'SHOP_OWNER',
        action: 'TICKET_CREATED',
        newValue: 'NORMAL Priority',
        createdAt: '2026-10-08T19:30:00Z'
      }
    ]
  }
];
