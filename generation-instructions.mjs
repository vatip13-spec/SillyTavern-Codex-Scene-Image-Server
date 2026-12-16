// Applied at the final CLI handoff, independently of the prompt-writing model.
export const anatomyGuidance = `BODY CONSTRUCTION REQUIREMENTS
Preserve the scene, cast, identities, intended actions, clothing, and selected visual style from the visual brief. Construct each person as one coherent three-dimensional body with natural proportions, plausible joints, and consistent perspective.
Connect each arm to its own shoulder through one elbow and wrist, and each leg to its own hip through one knee and ankle. Keep each hand, limb, and point of contact associated with its owner. Resolve overlapping people as separate complete bodies, with natural occlusion rather than duplicated or merged limbs.
For seated poses, preserve the volume of the pelvis and buttocks below the waist. The buttocks bear weight on the floor or seat, keeping the waist above that surface. The lower back joins the pelvis, and the thighs emerge from the hips at a plausible height. Keep this underlying body volume beneath clothing, even when partly hidden, without emphasizing or exposing the buttocks. Distinguish sitting on a surface from leaning against furniture.
Arrange the pelvis, thighs, knees, lower legs, and feet as one physically possible pose. Make the person's weight and support consistent with that pose. Preserve explicit scene actions and resolve unspecified joint positions naturally. Allow hidden body parts to remain hidden while maintaining their implied connections. Apply these requirements where relevant to the depicted pose; keep standing, kneeling, and reclining actions as described.
Render the requested scene directly, without adding anatomy diagrams, instructional text, extra people, or diagnostic overlays.`;

export function buildGenerationBrief(prompt, referenceText = '') {
    return [
        'VISUAL BRIEF', prompt,
        referenceText,
        anatomyGuidance,
    ].filter(Boolean).join('\n\n');
}

export const generatorHandoff = 'Include the BODY CONSTRUCTION REQUIREMENTS from the supplied brief in the actual prompt sent to the built-in image generation tool, together with the scene and any reference images. These are image rendering instructions, not merely a checklist to acknowledge in your text response. Do not omit them when preparing the image tool call.';
