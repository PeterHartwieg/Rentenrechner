/**
 * Marks the buttons that open the quick estimate ("Meine Rente einschätzen").
 * When the button that opened the dialog has been unmounted by the time it
 * closes (the landing view hands over to the plan), focus returns to the
 * launcher now on screen instead of falling back to <body> (QA-05).
 */
export const ONBOARDING_LAUNCHER_PROPS = { 'data-onboarding-launcher': '' } as const
export const ONBOARDING_LAUNCHER_SELECTOR = '[data-onboarding-launcher]'
