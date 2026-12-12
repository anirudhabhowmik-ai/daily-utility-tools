
import type { Metadata } from "next";
import ToolLandingPage from "../ToolLandingPage";
import EXIFMetadataViewer from "./ExifMetadataViewer";

export const metadata: Metadata = {
  title: "Free EXIF Metadata Viewer Online – View Image Details | ToolsAB",
  description:
    "View EXIF metadata from photos online. Inspect camera details, capture dates, lens settings, image information, and GPS location data. Free browser-based EXIF viewer.",
  alternates: {
    canonical: "https://toolsab.com/tools/exif-metadata-viewer",
  },
};

export default function EXIFMetadataViewerPage() {
  return (
    <ToolLandingPage
      toolContent={<EXIFMetadataViewer />}
      title="Free EXIF Metadata Viewer"
      summary="Inspect hidden information stored inside your photos. View camera details, image settings, capture dates, lens information, and GPS metadata directly in your browser."
      highlights={[
        "Read EXIF metadata from image files",
        "View camera make and model",
        "Inspect capture date and time",
        "Check exposure, ISO, aperture, and shutter speed",
        "View GPS metadata when available",
        "Search and organize metadata fields",
        "Export metadata as CSV or copy it to your clipboard",
        "No account or server upload required",
      ]}
      steps={[
        "Select an image from your device.",
        "Wait while the tool reads its available metadata.",
        "Explore camera, date, lens, image, and GPS information.",
        "Use the search field to find specific metadata fields.",
        "Copy the metadata or export it as a CSV file.",
      ]}
      faqs={[
        {
          question: "What is EXIF metadata?",
          answer:
            "EXIF stands for Exchangeable Image File Format. It stores information associated with an image, such as camera model, capture date, exposure settings, lens details, and sometimes GPS coordinates.",
        },
        {
          question: "Can I see which camera took a photo?",
          answer:
            "Yes. If the information is stored in the image, the viewer can display the camera manufacturer and model.",
        },
        {
          question: "Can this tool show where a photo was taken?",
          answer:
            "If the image contains GPS metadata, the viewer can display the available GPS fields and coordinate values. Not all photos contain location information.",
        },
        {
          question: "Why does my image show no EXIF data?",
          answer:
            "Some image formats and editing or social media applications remove metadata when images are saved or shared. Screenshots and exported images may also contain little or no EXIF information.",
        },
        {
          question: "Does this EXIF viewer upload my photos?",
          answer:
            "No. The image is processed locally in your browser using the exifr library. The tool does not send your image to a processing server.",
        },
        {
          question: "Can I download the metadata?",
          answer:
            "Yes. You can copy the metadata to your clipboard or export the available fields as a CSV file.",
        },
      ]}
      note="Metadata availability depends on the image format and whether the original metadata has been preserved. GPS information can reveal a photo's location, so review location fields carefully before sharing images publicly."
    />
  );
}
