import React from "react";
import { Sparkles, Stethoscope, FlaskConical, Sprout, ShieldCheck } from "lucide-react";

export const FEATURE_CARDS = [
  {
    icon: Stethoscope,
    title: "Disease Diagnostics",
    desc: "Identify leaf spots, blights, and rust symptoms early.",
    prompt: "How do I identify and treat early blight on tomato leaves?",
  },
  {
    icon: FlaskConical,
    title: "Organic Treatments",
    desc: "Natural neem oil & bio-fungicide spray schedules.",
    prompt: "What is the correct neem oil mixture ratio for organic pest control?",
  },
  {
    icon: Sprout,
    title: "Crop Care & Soil",
    desc: "Soil pH balancing, fertilizer ratios & crop rotation.",
    prompt: "What are the best crop rotation practices for potato and corn?",
  },
  {
    icon: ShieldCheck,
    title: "Pest Prevention",
    desc: "Preventive measures against aphid & armyworm outbreaks.",
    prompt: "How to prevent fall armyworm infestations in maize crops?",
  },
];

export default function FeatureCards({ userName, onSelectPrompt }) {
  return (
    <div className="py-6 animate-fade-in">
      {/* Hero Header */}
      <div className="text-center mb-8">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-[#15803d] flex items-center justify-center mb-3 shadow-md shadow-emerald-900/20">
          <Sparkles className="w-6 h-6 text-white" />
        </div>
        <h2 className="font-[Outfit] text-2xl font-bold text-[#0f241a] dark:text-white mb-1.5 tracking-wide">
          What can I help you farm today, {userName}?
        </h2>
        <p className="text-slate-600 dark:text-gray-400 text-xs max-w-md mx-auto">
          Real-time crop advisory, plant disease diagnosis, and custom organic treatment schedules.
        </p>
      </div>

      {/* Rich 2x2 Feature Suggestion Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-2xl mx-auto">
        {FEATURE_CARDS.map((card, idx) => {
          const Icon = card.icon;
          return (
            <button
              key={idx}
              onClick={() => onSelectPrompt(card.prompt)}
              className="chat-feature-card group text-left p-4 rounded-2xl transition-all flex flex-col justify-between cursor-pointer"
            >
              <div className="flex items-center gap-3 mb-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#15803d] flex items-center justify-center text-white transition-all shadow-sm flex-shrink-0">
                  <Icon className="w-4.5 h-4.5 text-white" strokeWidth={2} />
                </div>
                <span className="font-[Outfit] text-sm font-bold text-[#0f241a] dark:text-white group-hover:text-[#15803d] transition-colors">
                  {card.title}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-gray-400 leading-snug">
                {card.desc}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
