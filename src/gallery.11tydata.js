// Works out each gallery photo's classes and inline styles here, so
// gallery.html only prints values. (Prettier reflows Nunjucks logic written
// inside HTML, which can break the strings in it.)
//
// --ar: the desktop shape, when a photo in galleryPage.json overrides its
//   layout's default (aspectRatio).
// --native-ar: the photo's real shape, from imageSizes. On phones
//   (gallery.css), landscape photos and full-width bands use it to show
//   uncropped once everything stacks. Portrait photos in half boxes keep
//   their 4:5 crop.

const ratio = (size) => `${size.width} / ${size.height}`;

function photoView(photo, sizes) {
  const isStack = photo.layout === "stack";
  const srcs = isStack ? photo.src : [photo.src];
  const alts = isStack ? photo.alt : [photo.alt];
  const positions = isStack
    ? photo.objectPosition || []
    : [photo.objectPosition];

  const boxClass = ["gallery-photo", `gallery-photo--${photo.layout}`];
  const boxStyle = [];
  if (photo.aspectRatio) boxStyle.push(`--ar: ${photo.aspectRatio}`);

  // Single photos: the box takes the photo's real shape on phones.
  const size = isStack ? null : sizes[photo.src];
  if (size && (size.width > size.height || photo.layout === "full")) {
    boxClass.push("gallery-photo--native");
    boxStyle.push(`--native-ar: ${ratio(size)}`);
  }

  // Stacked pairs: each image takes its own real shape on phones.
  const images = srcs.map((src, i) => {
    const style = [];
    if (isStack && sizes[src]) style.push(`--native-ar: ${ratio(sizes[src])}`);
    if (positions[i]) style.push(`object-position: ${positions[i]}`);
    return { src, alt: alts[i], style: style.join("; ") };
  });

  return {
    boxClass: boxClass.join(" "),
    boxStyle: boxStyle.join("; "),
    images,
  };
}

module.exports = {
  eleventyComputed: {
    gallerySections: (data) =>
      data.galleryPage.sections.map((section) => ({
        ...section,
        photos: section.photos.map((photo) =>
          photoView(photo, data.imageSizes)
        ),
      })),
  },
};
