import { NextRequest, NextResponse } from "next/server";
import { chatJSON, ProviderSettings } from "../../../lib/ai-client";
import { candidateFacts } from "../../../lib/prompts";
import { screenDraft } from "../../../lib/server/draft-confidentiality";
import { FormQAResultSchema } from "../../../lib/schemas";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 120;

export type FormQA = {
  question: string;
  answer: string;
};

export async function POST(req: NextRequest) {
  try {
    const { questionsText, jdContext, companyName, roleTitle, profile, providerSettings } = await req.json() as {
      questionsText: string;
      jdContext?: string;
      companyName?: string;
      roleTitle?: string;
      profile: any;
      providerSettings?: ProviderSettings;
    };

    if (!questionsText?.trim()) {
      return NextResponse.json({ error: "Missing questionsText" }, { status: 400 });
    }

    const jdSnippet = jdContext ? jdContext.slice(0, 2000) : "";

    const prompt = `You are a career coach helping a candidate write compelling application form answers. Read the questions below and write a tailored response to each one, drawing on the candidate's actual background.

CANDIDATE FACTS (use nothing about the candidate that is not here):
${candidateFacts(profile)}

JOB CONTEXT:
- Company: ${companyName ?? "the company"}
- Role: ${roleTitle ?? "this role"}
${jdSnippet ? `- Job description excerpt:\n${jdSnippet}` : ""}

FORM INPUT (extract every distinct question from the text below, then answer each):
---
${questionsText.slice(0, 4000)}
---

RULES FOR ANSWERS:
1. Write in first person, past/present tense as appropriate.
2. Use STAR format (Situation, Task, Action, Result) for behavioural questions — but write it as flowing prose, not labelled sections.
3. Quantify wherever the candidate's background supports it. Do not invent metrics.
4. For "Why this company / role?" questions, use the JD context above to be specific.
5. Keep each answer to 3-5 sentences unless the question clearly warrants more (e.g. "describe a project in detail").
6. Never use em dashes. Use commas or restructure.
7. If the text contains a question with a word-count or character limit (e.g. "max 250 words"), stay within it.
8. If you cannot find at least one clear question in the text, return an error message in the first QA pair.

Output JSON only:
{
  "qa": [
    { "question": "Exact question text", "answer": "Answer..." },
    { "question": "Second question", "answer": "Answer..." }
  ]
}`;

    const data = await chatJSON<{ qa: FormQA[] }>(
      [{ role: "user", content: prompt }],
      { temperature: 0.4, maxTokens: 4000, task: "form_answers" },
      providerSettings,
      FormQAResultSchema
    );

    // Every answer gets the same confidentiality substitution and gate as the resume.
    const screened = (data.qa ?? []).map(x => { const sc = screenDraft(x.answer ?? ""); return { ...x, answer: sc.text, ...(sc.ok ? {} : { blockedTerms: sc.labels }) }; });
    return NextResponse.json({ qa: screened, confidentiality: { ok: screened.every(x => !("blockedTerms" in x)), terms: [...new Set(screened.flatMap(x => ("blockedTerms" in x ? x.blockedTerms as string[] : [])))] } });
  } catch (e: any) {
    return errorResponse(e, "/api/generate-form-answers", "Answer generation failed");
  }
}
