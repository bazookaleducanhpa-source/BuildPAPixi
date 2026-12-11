import { playgroundField } from './playground-sdk/field.js';

export const settings = {
    level: playgroundField("level", 10, {"label": "Level", "type": "number", "min": 1, "max": 50, "step": 1}),
    clicks: playgroundField("clicks", 0, {"label": "Số xô chọn để hiện endcard (0 = tắt)", "type": "number", "min": 0, "max": 99, "step": 1}),
    scale: playgroundField("scale", 1, {"label": "Tỉ lệ model", "type": "number", "min": 0.1, "max": 2, "step": 0.05}),
    positionX: playgroundField("positionX", 0, {"label": "Vị trí model X", "type": "number", "min": -360, "max": 360, "step": 1}),
    positionY: playgroundField("positionY", 0, {"label": "Vị trí model Y", "type": "number", "min": -360, "max": 360, "step": 1}),
    positionZ: playgroundField("positionZ", 0, {"label": "Vị trí model Z", "type": "number", "min": -360, "max": 360, "step": 1}),
    rotationX: playgroundField("rotationX", 0, {"label": "Góc xoay ban đầu X", "type": "number", "min": -360, "max": 360, "step": 0.1}),
    rotationY: playgroundField("rotationY", 0, {"label": "Góc xoay ban đầu Y", "type": "number", "min": -360, "max": 360, "step": 0.1}),
    rotationZ: playgroundField("rotationZ", 0, {"label": "Góc xoay ban đầu Z", "type": "number", "min": -360, "max": 360, "step": 0.1}),
    pauseSpin: playgroundField("pauseSpin", false, {"label": "Dừng tự xoay", "type": "boolean"}),
    download: playgroundField("download", true, {"label": "Hiện nút Download", "type": "boolean"}),
    tutorial: playgroundField("tutorial", true, {"label": "Bật tutorial", "type": "boolean"}),
    instruction: playgroundField("instruction", "Choose the right bucket color", {"label": "Chữ tutorial", "type": "text"}),
    timer: playgroundField("timer", true, {"label": "Bật đồng hồ", "type": "boolean"}),
    seconds: playgroundField("seconds", 60, {"label": "Thời gian (giây)", "type": "number", "min": 1, "max": 600, "step": 1}),
    endLogo: playgroundField("endLogo", "", {"label": "Logo endcard", "type": "image"}),
    instructionColor: playgroundField("instructionColor", "#ffffff", {"label": "Tutorial text color", "type": "color"}),
};
