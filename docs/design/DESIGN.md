# CareCircle visual design system

The existing [CareCircle Mobile App Design System](https://stitch.withgoogle.com/projects/14634541401179098960) project is the visual source for CareCircle. The project calls the theme **Calm Care Circle**. The 25 screens use a light, mobile-first layout with cool indigo surfaces, strong navy text, white cards, status chips, and generous space around actions.

Use the corresponding approved screenshot for layout and visual implementation. Use the [screen mapping](SCREEN_MAPPING.md) and finalized [PRD](../prd.md), [UI/UX specification](../ui-ux-specification.md), [decisions](../DECISIONS.md), and [API contract](../api-design.md) for workflow and behavior.

## Color

| Role             | Stitch design notes                             | Machine theme                                                           |
| ---------------- | ----------------------------------------------- | ----------------------------------------------------------------------- |
| Brand and action | Indigo `#5B5CEB`, selected tint `#F0F0FF`       | Primary `#4140D1`, primary container `#5B5CEB`, on-primary `#FFFFFF`    |
| Canvas and card  | `#F7F8FC`, white `#FFFFFF`                      | Surface `#FAF9FF`, lowest container `#FFFFFF`, low container `#F1F3FF`  |
| Text and borders | Navy `#182238`, muted `#737D91`, line `#E5E8F0` | On-surface `#111B31`, variant text `#464555`, outline variant `#C7C4D7` |
| Success          | Teal `#16866D`                                  | Secondary `#006B56`, container `#93F5D7`                                |
| Attention        | Amber `#B7791F`                                 | Tertiary `#7B4C00`, container `#9C6201`                                 |
| Error            | Red `#C83F50`                                   | Error `#BA1A1A`, container `#FFDAD6`                                    |

Stitch's narrative notes, machine theme and generated screen classes have different literal values. These are observed references. Match the approved screen's visual hierarchy and verify contrast in the target UI before selecting semantic implementation tokens. Reserve low-contrast text treatments for supplementary information that still meets accessibility requirements. Status must have a visible label as well as color.

## Typography and layout

- **Inter** throughout the project theme. Stitch specifies 32/40px for display, 26/34px for large headlines, 22/30px for medium headlines, and 17/26px and 15/22px for body sizes. Use the PRD's 16px body baseline and support font scaling. Keep 11–13px treatments to supplementary labels.
- Screens use a vertical mobile composition. The theme notes use a 390px mobile baseline, 20px page margins, a 16px gutter, and a 4/8/12/16/20px spacing scale. Desktop behavior has no standalone Stitch reference.
- Cards are white or lightly tinted, separated by thin structural borders. Inputs use roughly 12px radius. Buttons and cards range around 14–18px with full pills for chips, badges and avatar fallbacks. Use tonal layering for cards and soft elevation for sheets and dialogs.
- Primary actions use prominent indigo fills. Secondary actions use a bordered light surface or a soft tint. Labels sit above form fields, with an indigo focus treatment. Preserve at least 48px touch targets and visible focus. Avoid using icon-only states where text is needed.
- Dose cards group time, medication instructions, state and eligible actions. Authorization screens use the same card system and restrained lock treatments. Role shells retain the approved Admin, Parent and Caregiver tab sets.
- The theme describes outline iconography. Existing HTML often uses Google Material Symbols. Treat the icon semantics and screenshot composition as references and use the application's approved icon implementation when frontend work is authorized.

## Reference exports

- All 25 screens have their original Stitch screenshot and generated HTML under [stitch/](stitch/). Screenshots preserve the exported JPG or PNG data. The mapping links to each file and records its Stitch screen ID.
- [Theme tokens](stitch/theme-tokens.json) preserve the project theme's structured palette, typography and spacing. [Stitch theme notes](stitch/THEME_REFERENCE.md) preserve the original theme reference, including examples that may fall outside approved product scope.
- [Image asset index](stitch/assets/index.json) identifies four downloaded standalone images and one shared image URL that returned HTTP 403. The screenshots remain the local visual reference for affected screens. External font, icon and Tailwind resources are prototype dependencies, and the HTML snapshots may still reference them. Viewing an HTML snapshot may fetch external resources. Use the local screenshots for offline review.
- Generated HTML is retained as a reference snapshot. It contains prototype copy, sample data, mock states, scripts, and controls documented as out of scope in the mapping. Build accessible React components against current API contracts when frontend work is approved.
