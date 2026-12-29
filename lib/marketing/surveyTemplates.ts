/** Sent when a campaign category has no template of its own. */
export const DEFAULT_SURVEY_TEMPLATE = "ns_customer_survey";

/** Templates that ask the guest for feedback; replies start the survey flow. */
const SURVEY_TEMPLATES = [DEFAULT_SURVEY_TEMPLATE, "ns_customer_rating"];

/** Is a reply to this template survey feedback, rather than a normal question? */
export function isSurveyTemplate(templateName: string | null | undefined): boolean {
  return SURVEY_TEMPLATES.includes(templateName || DEFAULT_SURVEY_TEMPLATE);
}
