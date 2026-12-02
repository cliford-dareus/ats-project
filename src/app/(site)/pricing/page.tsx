"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { Check, Sparkles, ArrowRight, ShieldCheck } from 'lucide-react';
import {
    PLANS,
    PLAN_ORDER,
    TRIAL_DAYS,
    TRIAL_PLAN,
    format_price,
    type BillingInterval,
} from '@/lib/billing/plans';

// All plan content (names, prices, features) comes from
// @/lib/billing/plans — the same config the billing enforcement reads —
// so this page can never promise a price or feature the code does not
// enforce. Every org starts on the Pro trial, so the paid cards' CTA is
// the same trial (or Manage billing when already signed in). Free is
// start-free; Enterprise is contact-sales (no self-serve checkout).
const PricingPage = () => {
    const [annual, setAnnual] = useState(true);
    const { isSignedIn } = useAuth();
    const interval: BillingInterval = annual ? 'annual' : 'monthly';

    return (
        <section id="pricing" className="py-16 md:py-24 bg-white border-b border-[#e8e6dc]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="text-center max-w-3xl mx-auto mb-12">
                    <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 mb-4">
                        Simple, honest pricing for growing teams.
                    </h2>
                    <p className="text-base sm:text-lg text-slate-600 mb-4">
                        Start free, upgrade when your hiring does. Every limit is shown up front — no surprises.
                    </p>
                    <p className="text-sm text-slate-500 mb-8">
                        Every plan starts with a {TRIAL_DAYS}-day {PLANS[TRIAL_PLAN].name} trial. No credit card required.
                    </p>

                    {/* Billing Switcher */}
                    <div className="inline-flex items-center gap-3 p-1.5 rounded-xl bg-slate-100 border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setAnnual(false)}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${!annual ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            Monthly Billing
                        </button>
                        <button
                            type="button"
                            onClick={() => setAnnual(true)}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${annual ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            <span>Annual Billing</span>
                            <span className="bg-emerald-800 text-emerald-100 text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                                2 months free
                            </span>
                        </button>
                    </div>
                </div>

                {/* Pricing Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-8 max-w-7xl mx-auto">
                    {PLAN_ORDER.map((planKey) => {
                        const plan = PLANS[planKey];
                        const isFree = planKey === 'free';
                        const isEnterprise = planKey === 'enterprise';
                        const ctaHref = isSignedIn ? '/settings/billing' : '/sign-up';
                        const ctaLabel = isSignedIn
                            ? 'Manage billing'
                            : isFree
                              ? 'Start free'
                              : `Start ${TRIAL_DAYS}-Day ${PLANS[TRIAL_PLAN].name} Trial`;
                        return (
                            <div
                                key={planKey}
                                className={plan.highlighted
                                    ? "rounded-2xl border-2 border-emerald-600 bg-white p-7 flex flex-col justify-between shadow-xl relative scale-100 xl:scale-105 z-10"
                                    : "rounded-2xl border border-slate-200 bg-[#fbfaf6] p-7 flex flex-col justify-between hover:border-slate-300 transition-all"}
                            >
                                {plan.badge && (
                                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-emerald-600 text-white text-[11px] font-extrabold uppercase tracking-wider px-3 py-1 rounded-full shadow-xs flex items-center gap-1">
                                        <Sparkles className="w-3 h-3" />
                                        <span>{plan.badge}</span>
                                    </div>
                                )}

                                <div>
                                    <h3 className="text-lg font-bold text-slate-900">{plan.name}</h3>
                                    <p className="text-xs text-slate-500 mt-1 mb-5">
                                        {plan.tagline}
                                    </p>

                                    <div className="mb-6">
                                        {plan.price_cents === null ? (
                                            <>
                                                <div className="flex items-baseline gap-1">
                                                    <span className="text-4xl font-extrabold text-slate-900">
                                                        Custom
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-500 mt-1">
                                                    tailored to your organization
                                                </p>
                                            </>
                                        ) : (
                                            <>
                                                <div className="flex items-baseline gap-1">
                                                    <span className="text-4xl font-extrabold text-slate-900">
                                                        {format_price(plan.price_cents[interval])}
                                                    </span>
                                                    <span className="text-xs font-medium text-slate-500">/ month</span>
                                                </div>
                                                <p className="text-xs text-slate-500 mt-1">
                                                    {isFree
                                                        ? 'free forever'
                                                        : annual
                                                          ? 'billed annually'
                                                          : 'billed monthly'}
                                                </p>
                                            </>
                                        )}
                                    </div>

                                    <ul className="space-y-3 text-xs text-slate-700 mb-8">
                                        {plan.display_features.map((feature) => (
                                            <li key={feature} className="flex items-center gap-2">
                                                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                                                <span>{feature}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>

                                {isEnterprise ? (
                                    <div className="w-full py-3 px-4 rounded-xl border border-slate-300 font-bold text-xs text-slate-800 bg-white shadow-xs text-center">
                                        Contact sales
                                    </div>
                                ) : plan.highlighted ? (
                                    <Link
                                        href={ctaHref}
                                        className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2"
                                    >
                                        <span>{ctaLabel}</span>
                                        <ArrowRight className="w-4 h-4" />
                                    </Link>
                                ) : (
                                    <Link
                                        href={ctaHref}
                                        className="w-full py-3 px-4 rounded-xl border border-slate-300 font-bold text-xs text-slate-800 bg-white hover:bg-slate-50 transition-colors shadow-xs text-center block"
                                    >
                                        {ctaLabel}
                                    </Link>
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* Reassurance banner */}
                <div className="mt-12 text-center text-xs text-slate-500 flex flex-wrap items-center justify-center gap-6">
                    <span className="flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        No credit card required for trial
                    </span>
                    <span>•</span>
                    <span>Cancel or change plans anytime</span>
                    <span>•</span>
                    <span>Your data is never deleted on downgrade</span>
                </div>
            </div>
        </section>
    );
};

export default PricingPage;
