# Car Image Finder — Chrome Extension

Search for car images and drag-and-drop them directly into file upload inputs and custom dropzones on any page.

## Installation

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer Mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `car-image-finder/` folder
5. The extension icon will appear in your toolbar

## Usage

1. Navigate to any page with a file upload input or custom dropzone
2. Click the **Car Image Finder** extension icon — a floating panel appears in the top-right corner
3. Type a search query (e.g. "Toyota Supra", "Ducati Panigale", "BMW M3") and press Enter or click **Search**
4. Drag a thumbnail from the results grid and drop it onto the upload area on the page
5. The image is fetched as a file and injected into the target — works with both native `<input type="file">` elements and custom div-based dropzones
6. The panel is draggable — grab the dark header bar to reposition it
7. Click the **x** button or click the extension icon again to hide the panel
