
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import CSSGradientGenerator from "./CSSGradientGenerator";

export const metadata: Metadata = {
  title:
    "Free CSS Gradient Generator – Create Beautiful Gradients Online | ToolsAB",
  description:
    "Create beautiful CSS gradients online for free. Generate linear, radial and conic gradients, customize colors and angles, preview instantly, and copy CSS code for your website.",
  alternates: {
    canonical: "/tools/css-gradient-generator",
  },
};

export default function CSSGradientGeneratorPage() {
  return (
    <ToolLandingPage
      toolContent={<CSSGradientGenerator />}
      title="Free CSS Gradient Generator"
      summary="Create beautiful CSS gradients for websites, landing pages, buttons, cards, and other design elements. This free CSS Gradient Generator lets you build custom linear, radial, and conic gradients with multiple colors and adjustable positions. Experiment with gradient angles, explore ready-made presets, and see your design update instantly in the live preview. When your gradient is ready, copy the generated CSS code or download your design as a PNG image. No coding knowledge, account, or registration is required."
      highlights={[
        "Create linear, radial, and conic CSS gradients in one place.",
        "Choose custom colors using the built-in color picker.",
        "Add multiple color stops to create more detailed gradients.",
        "Adjust the position of each color stop from 0% to 100%.",
        "Control gradient direction using the adjustable angle slider.",
        "Preview your gradient instantly while editing colors and settings.",
        "Explore ready-made gradient presets for quick inspiration.",
        "Copy the generated CSS code with a single click.",
        "Download your gradient preview as a PNG image.",
        "Remove unwanted color stops or add new ones as needed.",
        "Reset all settings and return to the default gradient.",
        "Use the tool on desktop, tablet, or mobile devices.",
        "Free to use without registration, login, or subscription.",
      ]}
      steps={[
        "Open the CSS Gradient Generator to start creating a gradient.",
        "Choose your preferred gradient type: Linear, Radial, or Conic.",
        "Select a color using the color picker or enter a HEX color code.",
        "Add more colors using the '+ Add Color Stop' button.",
        "Adjust the position of each color stop using its percentage field.",
        "For linear and conic gradients, move the angle slider to change the gradient direction.",
        "Watch the Live Preview section to see your gradient update automatically.",
        "Choose one of the Gradient Presets if you want to start with a ready-made design.",
        "Click 'Copy CSS' to copy the generated background CSS property.",
        "Click 'Download PNG' to save an image of your gradient.",
        "Use 'Reset Generator' to restore the default settings whenever you want.",
      ]}
      faqs={[
        {
          question: "What is a CSS gradient?",
          answer:
            "A CSS gradient is a smooth transition between two or more colors. Developers use gradients to create attractive website backgrounds, buttons, cards, banners, and other interface elements without using separate image files.",
        },
        {
          question: "What types of gradients can I create?",
          answer:
            "You can create three types of gradients: linear gradients that transition along a straight line, radial gradients that spread outward from a central point, and conic gradients that transition around a center point.",
        },
        {
          question: "Can I use more than two colors?",
          answer:
            "Yes. You can add multiple color stops to your gradient and customize each color and its position. The generator supports up to 10 color stops.",
        },
        {
          question: "How do I change the direction of a gradient?",
          answer:
            "Select Linear or Conic gradient and adjust the angle slider. The angle controls the direction in which the gradient transitions between colors.",
        },
        {
          question: "How do I use the generated CSS code?",
          answer:
            "Click the Copy CSS button and paste the copied background property into your website's CSS file or stylesheet. You can also use it inside an inline style declaration.",
        },
        {
          question: "Can I download my gradient as an image?",
          answer:
            "Yes. Click the Download PNG button to generate and save a PNG image of your selected gradient. The exported image is 1200 × 700 pixels.",
        },
        {
          question: "Do I need coding knowledge to use this tool?",
          answer:
            "No. You can create and customize gradients using the visual controls without writing CSS manually. The tool generates the CSS code automatically.",
        },
        {
          question: "Is this CSS Gradient Generator free?",
          answer:
            "Yes. The generator is free to use without creating an account, signing up, or paying a subscription.",
        },
        {
          question: "Does this tool work on mobile devices?",
          answer:
            "Yes. The interface is responsive and can be used on supported desktop, tablet, and mobile browsers.",
        },
        {
          question: "Are my gradient settings uploaded to a server?",
          answer:
            "No. Gradient creation and PNG generation happen directly in your browser. The tool does not require a backend or external API to create gradients.",
        },
      ]}
      note="Privacy First: Your gradient settings and design are processed directly in your browser. No account or registration is required, and your gradient colors are not uploaded to a ToolsAB server."
    />
  );
}
