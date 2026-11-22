(() => {
  "use strict";

  const root = document.getElementById("phoenix-room");
  const sim = window.Sim;
  if (!root || !sim) return;

  const find = part => document.getElementById("phoenix-room-" + part);
  const svgRoom = root.parentElement.querySelector(".twin-grid");
  const view = find("view");
  const stage = find("stage");
  const status = find("status");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const points = [...root.querySelectorAll("[data-room-hotspot]")];
  const selectors = [...root.querySelectorAll("[data-room-select]")];
  const components = {
    lamp: {
      name: "Pendant lamp",
      pin: "PA2 · RELAY OUTPUT",
      text: "The lamp illuminates while either the relay contact or the manual wall switch is closed.",
      position: [2.11, 2.62, -0.13], connection: "lamp",
    },
    plug: {
      name: "Switched socket",
      pin: "PA3 · RELAY OUTPUT",
      text: "The socket has simulated power only when the plug relay is closed. This path is independent of the lamp.",
      position: [3.24, 0.51, -3.03], connection: "plug",
    },
    door: {
      name: "Magnetic door contact",
      pin: "PA4 · DIGITAL INPUT",
      text: "The controller detects a contact transition. The phone timestamps each door event it receives.",
      position: [1.47, 2.43, -3.11], connection: "door",
    },
    manual: {
      name: "Manual wall switch",
      pin: "PARALLEL LAMP CONTACT",
      text: "The physical switch can keep the lamp on even after the app opens the PA2 relay contact.",
      position: [3.16, 1.49, -3.08], connection: "manual",
    },
    lm35: {
      name: "LM35 sensor",
      pin: "PE3 / AIN0 · ANALOG INPUT",
      text: "The simulated firmware samples the analog temperature input once per simulated second and compares it with the limit.",
      position: [-3.69, 1.64, -1.40], connection: "lm35",
    },
    firmware: {
      name: "TM4C123 LaunchPad",
      pin: "MCU · GPIO / ADC / UART1",
      text: "UART1 receives ASCII commands from the HC-05. The firmware coordinates inputs, relay outputs, telemetry and acknowledgments.",
      position: [1.17, 0.84, 1.88], connection: "firmware",
    },
  };
  const initialCamera = { yaw: 0.78, pitch: 0.59, distance: 14.5, center: [0,.87,0] };
  let camera = { ...initialCamera };
  let projection = null;
  let cameraChanged = true;
  let selection = "lamp";
  let latest = sim.state;
  let mode = "2d";
  let canvas = find("canvas");
  let renderer = null;
  let unsubscribe = null;
  let frame = 0;
  let draws = 0;
  let visible = false;
  let doorAngle = 0;
  let lastFrame = null;
  let signalUntil = 0;
  let signalLinks = [0,0,0,0];
  let lastActivity = null;
  let lastInitializationMs = null;
  const pointers = new Map();

  const vertexSource = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec3 aColor;
    attribute vec3 aFlags;
    uniform mat4 uViewProjection;
    uniform float uDoor;
    uniform mediump vec4 uDevice;
    varying mediump vec3 vPosition;
    varying mediump vec3 vNormal;
    varying mediump vec3 vColor;
    varying mediump vec2 vSurface;

    void main() {
      vec3 p = aPosition;
      vec3 n = aNormal;
      if (aFlags.z == 1.0) {
        float c = cos(uDoor);
        float s = sin(uDoor);
        mat2 spin = mat2(c, s, -s, c);
        vec2 hinge = vec2(1.03, -3.115);
        p.xz = spin * (p.xz - hinge) + hinge;
        n.xz = spin * n.xz;
      }
      if (aFlags.z == 2.0) {
        p.z += (p.y - 1.41) * (uDevice.z * 1.5 - 0.75);
      }
      vPosition = p;
      vNormal = n;
      vColor = aColor;
      vSurface = aFlags.xy;
      gl_Position = uViewProjection * vec4(p, 1.0);
    }
  `;

  const fragmentSource = `
    precision mediump float;
    uniform vec3 uEye;
    uniform vec4 uDevice;
    uniform vec4 uPaths;
    uniform vec2 uCut;
    uniform float uPhase;
    uniform float uLink;
    varying vec3 vPosition;
    varying vec3 vNormal;
    varying vec3 vColor;
    varying vec2 vSurface;

    void main() {
      float group = floor(vSurface.y + 0.5);
      if ((group == 1.0 && uCut.x < 0.5) || (group == 2.0 && uCut.y < 0.5)) discard;
      vec3 n = normalize(vNormal);
      vec3 key = normalize(vec3(-0.22, 0.94, 0.50));
      vec3 viewDir = normalize(uEye - vPosition);
      float keyFace = max(dot(n, key), 0.0);
      float sky = 0.29 + 0.29 * max(n.y, 0.0);
      float gloss = pow(max(dot(n, normalize(key + viewDir)), 0.0), 26.0) * 0.13;
      vec3 result = vColor * (vec3(0.67, 0.86, 1.08) * sky + vec3(0.58, 0.59, 0.57) * keyFace)
        + vec3(0.053, 0.065, 0.09) + gloss * vec3(0.66, 0.85, 1.0);
      vec3 toLamp = vec3(2.11, 2.43, -0.13) - vPosition;
      float angular = smoothstep(0.45, 0.89, normalize(toLamp).y);
      float facing = max(dot(n, normalize(toLamp)), 0.05);
      float amber = uDevice.x * angular * facing * 1.8 / (0.7 + dot(toLamp, toLamp) * 0.37);
      result += vec3(1.0,0.57,0.24) * amber * (0.45 + vColor * 0.71);
      float mat = floor(vSurface.x + 0.5);
      if (mat == 1.0) result = mix(result, vec3(1.0,0.86,0.57), uDevice.x);
      if (mat == 2.0) result = mix(result, vec3(0.28,0.95,0.71), uDevice.y);
      if (mat == 3.0) result = mix(result, vec3(0.28,0.87,0.78), uDevice.z);
      if (mat == 4.0) result = mix(vec3(0.30,0.85,0.88), vec3(1.0,0.24,0.26), uDevice.w);
      if (mat == 9.0) result = mix(vec3(0.73,0.38,0.25), vec3(0.37,0.95,0.71), uLink);
      if (mat == 10.0) result += vec3(0.021,0.099,0.162);
      if (mat > 4.0 && mat < 9.0) {
        float power = dot(vec4(mat == 5.0, mat == 6.0, mat == 7.0, mat == 8.0), uPaths);
        float spark = smoothstep(0.58, 0.95, sin(2.2 * (vPosition.x + vPosition.z) - uPhase));
        result = mix(result * 0.65, vColor * (0.65 + 0.6 * spark), 0.64 * power);
      }
      if (mat == 11.0) result = vec3(0.08,0.14,0.21) + vColor * 0.45;
      gl_FragColor = vec4(clamp(result, 0.0, 1.0), 1.0);
    }
  `;

  const difference = (a,b) => a.map((v,i) => v - b[i]);
  const dot = (a,b) => a.reduce((sum,v,i) => sum + v * b[i], 0);
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const unit = v => {
    const length = Math.hypot(...v) || 1;
    return v.map(n => n / length);
  };
  const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
  const rgb = hex => [16,8,0].map(shift => ((hex >> shift) & 255) / 255);

  function viewProjection(aspect) {
    const fit = Math.max(1, 1.29 / aspect);
    const distance = camera.distance * fit;
    const radial = Math.cos(camera.pitch) * distance;
    const eye = [
      camera.center[0] + Math.sin(camera.yaw) * radial,
      camera.center[1] + Math.sin(camera.pitch) * distance,
      camera.center[2] + Math.cos(camera.yaw) * radial,
    ];
    const back = unit(difference(eye,camera.center));
    const right = unit(cross([0,1,0],back));
    const up = cross(back,right);
    const view = [
      right[0],up[0],back[0],0, right[1],up[1],back[1],0, right[2],up[2],back[2],0,
      -dot(right,eye),-dot(up,eye),-dot(back,eye),1,
    ];
    const f = 1 / Math.tan(0.34);
    const near = .12;
    const far = 70;
    const projection = [
      f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)/(near-far),-1, 0,0,2*far*near/(near-far),0,
    ];
    const matrix = Float32Array.from({length:16}, (_, i) => {
      const row = i % 4;
      const offset = i - row;
      return projection[row] * view[offset] + projection[row+4] * view[offset+1] +
        projection[row+8] * view[offset+2] + projection[row+12] * view[offset+3];
    });
    return {matrix,eye};
  }

  function mesh() {
    const vertices = [];
    const triangle = (a,b,c,color,flags,normal = unit(cross(difference(b,a),difference(c,a)))) => {
      for (const position of [a,b,c]) vertices.push(...position,...normal,...color,...flags);
    };
    const quad = (a,b,c,d,color,flags,normal) => {
      triangle(a,b,c,color,flags,normal);
      triangle(a,c,d,color,flags,normal);
    };
    const box = (x,y,z,w,h,d,hex,material=0,wall=0,hinge=0) => {
      const u=x-w/2, v=x+w/2, b=y-h/2, t=y+h/2, n=z-d/2, f=z+d/2;
      const a=[u,b,n], B=[v,b,n], c=[v,t,n], D=[u,t,n], e=[u,b,f], F=[v,b,f], g=[v,t,f], H=[u,t,f];
      const color = rgb(hex), flags = [material,wall,hinge];
      quad(e,F,g,H,color,flags,[0,0,1]);
      quad(B,a,D,c,color,flags,[0,0,-1]);
      quad(a,e,H,D,color,flags,[-1,0,0]);
      quad(F,B,c,g,color,flags,[1,0,0]);
      quad(D,H,g,c,color,flags,[0,1,0]);
      quad(a,B,F,e,color,flags,[0,-1,0]);
    };
    const cylinder = (x,y,z,top,bottom,height,hex,material=0,count=24) => {
      const color = rgb(hex), flags = [material,0,0];
      const floor = y-height/2, ceil = y+height/2;
      for (let i=0; i<count; i++) {
        const a=2*Math.PI*i/count, b=2*Math.PI*(i+1)/count;
        const lowA=[x+Math.cos(a)*bottom,floor,z+Math.sin(a)*bottom];
        const lowB=[x+Math.cos(b)*bottom,floor,z+Math.sin(b)*bottom];
        const highA=[x+Math.cos(a)*top,ceil,z+Math.sin(a)*top];
        const highB=[x+Math.cos(b)*top,ceil,z+Math.sin(b)*top];
        quad(lowA,highA,highB,lowB,color,flags);
        triangle([x,floor,z],lowA,lowB,color,flags,[0,-1,0]);
        triangle([x,ceil,z],highB,highA,color,flags,[0,1,0]);
      }
    };
    const line = (a,b,color,material,thickness=.027) => {
      if (a[0] === b[0]) box(a[0],.053,(a[1]+b[1])/2,thickness,.012,Math.abs(a[1]-b[1]),color,material);
      else box((a[0]+b[0])/2,.053,a[1],Math.abs(a[0]-b[0]),.012,thickness,color,material);
    };
    const path = (coordinates,color,material) => {
      for (let i=1; i<coordinates.length; i++) line(coordinates[i-1],coordinates[i],color,material);
    };
    const backWall = (x,y,w,h,color=0x425768) => box(x,y,-3.33,w,h,.34,color,0,1);
    const leftWall = (z,y,d,h,color=0x3d5362) => box(-4.03,y,z,.32,h,d,color,0,2);

    // Layered foundation and alternating textured floor courses.
    box(0,-.36,0,8.60,.13,7.12,0x162431);
    box(0,-.23,0,8.42,.17,6.94,0x21374c);
    box(0,-.14,0,8.49,.038,6.99,0x53aab6);
    box(0,-.063,0,8.31,.12,6.82,0x354b59);
    const courses = [0x53616b,0x475966,0x4b5b66,0x42535c,0x566570];
    for (let z=0; z<14; z++) {
      const depth = 6.70 / 14;
      const offset = z % 2 ? .64 : 0;
      let x=-4.12;
      for (let row=0; x<4.11; row++) {
        const len = Math.min(row===0 ? 1.73-offset : 1.73,4.12-x);
        box(x+len/2,.006,-3.35+depth*(z+.5),len-.014,.023,depth-.014,courses[(z*3+row*2)%courses.length]);
        x += len;
      }
    }
    for (let i=0; i<18; i++) {
      box(-3.75+i*.44,-.245,3.565,.15,.019,.013,i%3===0?0x88bac3:0x3c596b);
    }
    box(2.82,-.235,3.566,1.19,.059,.016,0x50768b,11);

    // Cutaway walls, broad glazing and framed door recess.
    leftWall(0,1.54,6.83,3.08);
    leftWall(0,3.11,6.89,.10,0x6a919b);
    for (let i=0; i<8; i++) box(-3.857,1.63,-3.19+i*.88,.015,2.78,.016,0x304658,0,2);
    backWall(-3.66,1.54,.96,3.08);
    backWall(-1.75,.57,2.86,1.14);
    backWall(-1.75,2.89,2.86,.38);
    backWall(.36,1.54,1.32,3.08);
    backWall(1.80,2.79,1.56,.57);
    backWall(3.34,1.54,1.55,3.08);
    backWall(0,3.11,8.31,.10,0x73939e);
    box(-3.847,.08,.06,.067,.135,6.67,0x74939a,0,2);
    box(-1.54,.08,-3.133,5.02,.135,.056,0x8a9b9c,0,1);
    box(3.35,.08,-3.133,1.53,.135,.056,0x8a9b9c,0,1);
    box(-1.75,1.88,-3.45,2.85,1.56,.061,0x3a6183,10,1);
    for (let i=0;i<12;i++) {
      const height = .13 + ((i*11)%9)*.063;
      box(-3.07+i*.239,1.1+height/2,-3.404,.16,height,.019,0x284255,0,1);
      if (i%3===0) box(-3.07+i*.239,1.13+height*.7,-3.389,.026,.026,.009,0x708f9d,10,1);
    }
    for (const x of [-3.16,-1.75,-.35]) box(x,1.91,-3.26,.073,1.59,.31,0x8aacb6,0,1);
    for (const y of [1.13,1.84,2.68]) box(-1.75,y,-3.25,2.87,.069,.32,0x85a5b1,0,1);
    box(-1.75,1.10,-3.11,2.98,.085,.37,0x8d9d9c,0,1);
    for (const x of [1.03,2.57]) box(x,1.27,-3.165,.094,2.5,.26,0x74827c,0,1);
    box(1.80,2.47,-3.17,1.64,.108,.26,0x788a84,0,1);
    box(1.795,.048,-3.214,1.52,.062,.32,0x899390);
    box(1.788,1.24,-3.115,1.44,2.38,.113,0x555e61,0,0,1);
    for (const y of [.61,1.7]) {
      box(1.785,y,-3.046,1.14,.91,.041,0x899594,0,0,1);
      box(1.785,y,-3.020,1.02,.80,.028,0x667774,0,0,1);
    }
    box(2.30,1.23,-2.995,.052,.16,.045,0x51493e,0,0,1);
    box(2.25,1.25,-2.958,.158,.042,.049,0xc8a873,0,0,1);
    box(1.47,2.41,-2.959,.19,.055,.044,0x64c7cc,0,1);

    // Wall plate, socket and temperature module.
    box(3.18,1.43,-3.105,.35,.39,.095,0xa7b7b6,0,1);
    box(3.18,1.43,-3.043,.145,.232,.074,0x6c8287,3,1,2);
    box(3.18,1.43,-2.998,.075,.112,.018,0xa8b9bb,0,1,2);
    box(3.24,.51,-3.106,.48,.33,.096,0x8fa3a9,0,1);
    for (const x of [3.12,3.28]) box(x,.52,-3.05,.044,.087,.023,0x15293e,0,1);
    box(3.41,.52,-3.044,.045,.064,.024,0x27445a,2,1);
    box(-3.812,1.55,-1.4,.143,.36,.53,0x8ba6aa,0,2);
    box(-3.729,1.55,-1.4,.037,.26,.411,0x324c61,0,2);
    for (let i=0;i<3;i++) box(-3.703,1.49+i*.045,-1.35,.012,.014,.22,0x78b6c3,0,2);
    box(-3.698,1.60,-1.543,.022,.052,.042,0x64bac4,4,2);

    // Furniture, pendant assembly, cabinet and original board model.
    const foot = (x,z) => box(x,.10,z,.085,.17,.085,0x273948);
    for (const x of [-3.29,-2.01]) for (const z of [-.24,1.80]) foot(x,z);
    box(-2.73,.42,.78,1.61,.40,2.40,0x485f65);
    box(-3.37,.78,.78,.35,.81,2.37,0x4b777e);
    for (const z of [-.26,1.82]) box(-2.71,.64,z,1.33,.29,.32,0x62848a);
    for (const z of [.25,1.28]) {
      box(-2.56,.665,z,1.03,.19,.937,0x56818a);
      box(-3.13,.89,z,.18,.48,.91,0x6a9299);
    }
    box(-2.49,.795,1.56,.38,.17,.36,0xc39a68);
    box(-.90,.033,.74,2.75,.029,2.64,0x39465f);
    for (const x of [-2.22,.42]) box(x,.054,.74,.016,.003,2.56,0x667b8b);
    for (const z of [-.55,2.03]) box(-.9,.054,z,2.66,.003,.016,0x667b8b);
    for (const x of [-1.27,-.42]) for (const z of [.31,1.14]) box(x,.20,z,.055,.35,.055,0x213643);
    box(-.84,.40,.72,1.18,.10,1.11,0x947f69);
    box(-1.09,.46,.91,.38,.034,.25,0x334f70);
    box(-1.045,.493,.9,.25,.032,.19,0xa48a72);
    cylinder(-.56,.485,.46,.085,.069,.075,0x8fbbc1,0,12);
    cylinder(-.56,.526,.46,.068,.068,.005,0x634f42,0,12);
    box(2.11,2.96,-1.73,.148,.10,3.02,0x516675);
    cylinder(2.11,2.88,-.13,.027,.027,.27,0x85959d,0,12);
    cylinder(2.11,2.59,-.13,.155,.428,.35,0xbd895f);
    cylinder(2.11,2.406,-.13,.402,.362,.028,0xaf9878,1);
    cylinder(2.11,2.407,-.13,.431,.431,.026,0x856b5b);
    cylinder(2.11,2.392,-.13,.355,.355,.021,0xa6a397,1);
    cylinder(3.20,.27,-2.14,.265,.217,.49,0x9c8271,0,16);
    cylinder(3.20,.501,-2.14,.231,.23,.035,0x384951,0,16);
    cylinder(3.18,.86,-2.13,.031,.044,.74,0x566b60,0,10);
    const leaf = rgb(0x568c77);
    for (let i=0;i<9;i++) {
      const a=i*2.399;
      const base=[3.18,.63+i*.073,-2.13];
      const tip=[base[0]+Math.cos(a)*.43,base[1]+.37,base[2]+Math.sin(a)*.43];
      const side = [Math.sin(a)*.10,0,-Math.cos(a)*.10];
      const mid = tip.map((v,index)=>(v+base[index])/2);
      const ridge=[mid[0],mid[1]+.105,mid[2]];
      const e=mid.map((v,j)=>v+side[j]), f=mid.map((v,j)=>v-side[j]);
      triangle(base,e,ridge,leaf,[0,0,0],[0,1,0]);
      triangle(ridge,e,tip,leaf,[0,0,0],[0,1,0]);
      const bright=rgb(0x6c9f80);
      triangle(base,ridge,f,bright,[0,0,0],[0,1,0]);
      triangle(ridge,tip,f,bright,[0,0,0],[0,1,0]);
    }
    box(1.17,.21,1.91,1.51,.403,.94,0x293e51);
    box(1.17,.435,1.91,1.58,.083,1.0,0x526a76);
    box(1.17,.18,2.39,1.36,.107,.028,0x3f6d80,11);
    box(1.17,.505,1.91,1.12,.056,.64,0xa34c57);
    box(1.17,.558,1.91,.32,.052,.30,0x182936);
    box(1.17,.59,1.91,.23,.019,.204,0x354f5f);
    box(.77,.552,1.91,.142,.064,.21,0xb8c2c1);
    for(let i=0;i<9;i++) {
      const x=.69+i*.12;
      for (const z of [1.65,2.166]) box(x,.557,z,.027,.052,.049,0xe3ba6d);
    }
    box(1.6,.555,1.96,.07,.048,.063,0x6bd4b4,9);
    for(const z of [1.74,2.04]) box(.95,.55,z,.103,.031,.067,0x344556);
    path([[1.17,1.91],[1.17,1.44],[2.11,1.44],[2.11,-.14]],0xd2ab73,5);
    path([[1.33,1.91],[1.33,1.52],[3.24,1.52],[3.24,-3.06]],0x70cdbe,6);
    path([[.98,1.81],[.98,1.47],[1.48,1.47],[1.48,-3.06]],0x999de1,7);
    path([[.85,1.85],[.85,1.40],[-3.72,1.40],[-3.72,-1.4]],0x66afbf,8);
    return new Float32Array(vertices);
  }

  function createRenderer(surface) {
    const gl = surface.getContext("webgl", {alpha:true, antialias:true, depth:true, powerPreference:"low-power"});
    if (!gl) return null;
    const compile = (type,source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if (gl.getShaderParameter(shader,gl.COMPILE_STATUS)) return shader;
      gl.deleteShader(shader);
      return null;
    };
    const vertex = compile(gl.VERTEX_SHADER,vertexSource);
    const fragment = compile(gl.FRAGMENT_SHADER,fragmentSource);
    const program = gl.createProgram();
    if (vertex) gl.attachShader(program,vertex);
    if (fragment) gl.attachShader(program,fragment);
    gl.linkProgram(program);
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
    const geometry = mesh();
    const vertexCount = geometry.length / 12;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,geometry,gl.STATIC_DRAW);
    gl.useProgram(program);
    ["aPosition","aNormal","aColor","aFlags"].forEach((name,index) => {
      const location = gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location,3,gl.FLOAT,false,48,index*12);
    });
    const uniforms = Object.fromEntries(["uViewProjection","uEye","uDoor","uDevice","uPaths","uCut","uPhase","uLink"]
      .map(name => [name,gl.getUniformLocation(program,name)]));
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0,0,0,0);
    return {
      paint(matrix,eye,door,devices,routes,phase,linked) {
        gl.viewport(0,0,surface.width,surface.height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(uniforms.uViewProjection,false,matrix);
        gl.uniform3fv(uniforms.uEye,eye);
        gl.uniform1f(uniforms.uDoor,door);
        gl.uniform4fv(uniforms.uDevice,devices);
        gl.uniform4fv(uniforms.uPaths,routes);
        gl.uniform2f(uniforms.uCut,Number(eye[2] > -3.2),Number(eye[0] > -3.9));
        gl.uniform1f(uniforms.uPhase,phase);
        gl.uniform1f(uniforms.uLink,Number(linked));
        gl.drawArrays(gl.TRIANGLES,0,vertexCount);
      },
      dispose(force) {
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        if (force && !gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  }

  function showReadouts(state) {
    const temp = state.initialized ? state.measuredTemperature.toFixed(1) : "—";
    Object.assign(root.dataset,{
      lamp:String(state.actualLamp), plug:String(state.plugPowered), door:String(state.doorOpen),
      manual:String(state.manualClosed), alarm:String(state.alarm), temperature:temp,
    });
    find("temperature").textContent = temp === "—" ? temp : temp + " °C";
    find("alarm").textContent = !state.initialized ? "—" : state.alarm ? "Active" : "Clear";
    find("lamp").textContent = (state.lampRelay ? "On" : "Off") + (state.actualLamp ? " · lit" : " · dark");
    find("plug").textContent = state.plugPowered ? "Powered" : "Off";
    find("door").textContent = state.doorOpen ? "Open" : "Closed";
    find("manual").textContent = state.manualClosed ? "Closed" : "Open";
    const confirmation = !state.connected ? "link offline" : state.app.fresh ? state.app.lastAck || "—" : "status pending";
    find("confirmation").textContent = "Phone confirmation · " + confirmation;
    const values = {lamp:state.lampRelay,plug:state.plugPowered,door:state.doorOpen,manual:state.manualClosed};
    for (const control of root.querySelectorAll("[data-room-act]")) {
      control.setAttribute("aria-pressed",String(values[control.dataset.roomAct]));
    }
  }

  function observe(state) {
    const signature = [state.actualLamp,state.lampRelay,state.plugPowered,state.doorOpen,state.manualClosed,
      state.alarm,state.initialized,state.measuredTemperature,state.app.lastAck,state.app.fresh,state.connected].join("|");
    latest = state;
    if (signature !== observe.signature) {
      observe.signature = signature;
      showReadouts(state);
    }
    const pose = [state.actualLamp,state.plugPowered,state.doorOpen,state.manualClosed,state.alarm,state.connected].join("|");
    if (pose !== observe.pose) {
      observe.pose = pose;
      requestDraw();
    }
    const activity = state.activity;
    if (activity !== lastActivity) {
      lastActivity = activity;
      if (activity && ["command","door","alarm","manual"].includes(activity.kind)) {
        const route = activity.path;
        signalLinks = ["lamp","plug","door","lm35"].map(key => Number(route.includes(key)));
        if (signalLinks.some(Boolean)) {
          signalUntil = performance.now() + 680;
          requestDraw();
        }
      }
    }
  }

  function updatePoints(matrix) {
    for (const node of points) {
      const [x,y,z] = components[node.dataset.roomHotspot].position;
      const w = matrix[3]*x+matrix[7]*y+matrix[11]*z+matrix[15];
      const u = (matrix[0]*x+matrix[4]*y+matrix[8]*z+matrix[12])/w;
      const v = (matrix[1]*x+matrix[5]*y+matrix[9]*z+matrix[13])/w;
      node.hidden = w <= 0 || Math.abs(u) > .95 || Math.abs(v) > .88;
      node.style.left = ((u+1)*50).toFixed(2) + "%";
      node.style.top = ((1-v)*50).toFixed(2) + "%";
    }
  }

  function draw(now) {
    frame = 0;
    if (!renderer || !visible || document.hidden) return;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const density = Math.min(devicePixelRatio || 1, 1.65, 1250 / width);
    const pixelsWide = Math.round(width*density), pixelsHigh = Math.round(height*density);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    const destination = latest.doorOpen ? 1.52 : 0;
    const delta = lastFrame === null ? 16 : clamp(now-lastFrame,1,40);
    lastFrame = now;
    doorAngle += (destination-doorAngle) * (1-Math.exp(-delta/76));
    if (Math.abs(doorAngle-destination) < .009) doorAngle = destination;
    const flashing = now < signalUntil;
    const routes = flashing ? signalLinks : [0,0,0,0];
    if (cameraChanged || projection?.width !== width || projection?.height !== height) {
      cameraChanged = false;
      projection = {...viewProjection(width/height),width,height};
      updatePoints(projection.matrix);
      const degrees = value => Math.round(value*180/Math.PI);
      const heading = ((degrees(camera.yaw)%360)+360)%360;
      find("heading").textContent = String(heading).padStart(3,"0") + "° / " + degrees(camera.pitch) + "°";
    }
    const {matrix,eye} = projection;
    const devices = [latest.actualLamp,latest.plugPowered,latest.manualClosed,latest.alarm].map(Number);
    renderer.paint(matrix,eye,doorAngle,devices,routes,now*.013,latest.connected);
    draws++;
    if (doorAngle !== destination || flashing) requestDraw();
    else lastFrame = null;
  }

  function requestDraw() {
    if (!frame && visible && renderer && !document.hidden) frame = requestAnimationFrame(draw);
  }

  function stopDrawing() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = null;
  }

  function contextualFocus(key,frameCamera = true) {
    const part = components[key];
    if (!part) return false;
    selection = key;
    find("pin").textContent = part.pin;
    find("component").textContent = part.name;
    find("description").textContent = part.text;
    for (const point of points) point.setAttribute("aria-pressed",String(point.dataset.roomHotspot === key));
    for (const button of selectors) button.setAttribute("aria-pressed",String(button.dataset.roomSelect === key));
    if (frameCamera) {
      const [x,y,z] = part.position;
      camera = {...initialCamera,center:[x*.28,.83+y*.25,z*.25],distance:11.8};
      cameraChanged = true;
      requestDraw();
    }
    return true;
  }

  function resetCamera() {
    camera = {...initialCamera};
    cameraChanged = true;
    requestDraw();
  }

  function contextLost(event) {
    event.preventDefault();
    selectMode("2d","The 3D graphics context was lost. The 2D schematic is active.");
    find("3d").focus({preventScroll:true});
  }

  function selectMode(requested,message = "") {
    if (requested !== "2d" && requested !== "3d") return false;
    if (requested === "3d" && reduce.matches) {
      return selectMode("2d","Reduced motion is enabled. Use the 2D schematic to operate the same simulation.");
    }
    if (requested === "3d" && mode !== "3d") {
      const surface = canvas.cloneNode(false);
      canvas.replaceWith(surface);
      canvas = surface;
      const started = performance.now();
      try {
        renderer = createRenderer(canvas);
      } catch {
        renderer = null;
      }
      lastInitializationMs = performance.now()-started;
      if (!renderer) {
        return selectMode("2d","3D graphics are unavailable in this browser. The 2D schematic is active.");
      }
      canvas.addEventListener("webglcontextlost",contextLost);
      doorAngle = sim.state.doorOpen ? 1.52 : 0;
      observe.signature = null;
      observe.pose = null;
      unsubscribe = sim.subscribe(observe);
    }
    if (requested === "2d" && renderer) {
      stopDrawing();
      unsubscribe?.();
      unsubscribe = null;
      canvas.removeEventListener("webglcontextlost",contextLost);
      renderer.dispose(true);
      renderer = null;
      projection = null;
      signalUntil = 0;
      lastActivity = null;
      pointers.clear();
      canvas.width = canvas.height = 1;
    }
    mode = requested;
    root.dataset.mode = mode;
    find("2d").setAttribute("aria-pressed",String(mode === "2d"));
    find("3d").setAttribute("aria-pressed",String(mode === "3d"));
    find("3d").setAttribute("aria-disabled",String(reduce.matches));
    view.hidden = mode === "2d";
    svgRoom.hidden = mode === "3d";
    status.hidden = !message;
    status.textContent = message;
    if (mode === "3d") {
      const rect = stage.getBoundingClientRect();
      visible = rect.top < innerHeight && rect.bottom > 0;
      requestDraw();
    }
    return mode === "3d";
  }

  function moveCamera(yaw,pitch,scale=1) {
    camera.yaw += yaw;
    camera.pitch = clamp(camera.pitch+pitch,.30,1.23);
    camera.distance = clamp(camera.distance*scale,6.9,23);
    cameraChanged = true;
    requestDraw();
  }

  const cameraActions = {
    left:() => moveCamera(-.18,0), right:() => moveCamera(.18,0),
    closer:() => moveCamera(0,0,.86), farther:() => moveCamera(0,0,1.17), reset:resetCamera,
  };
  const deviceActions = {lamp:"toggleLamp",plug:"togglePlug",door:"toggleDoor",manual:"toggleManual"};

  root.addEventListener("click",event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.id === "phoenix-room-3d") selectMode("3d");
    if (button.id === "phoenix-room-2d") selectMode("2d");
    if (button.id === "phoenix-room-reset-sim") {
      sim.free();
      resetCamera();
    }
    const inspected = button.dataset.roomSelect || button.dataset.roomHotspot;
    if (inspected) contextualFocus(inspected,false);
    if (button.dataset.roomCamera) cameraActions[button.dataset.roomCamera]();
    if (button.dataset.roomAct) sim[deviceActions[button.dataset.roomAct]]();
  });
  document.querySelector("[data-phoenix-open-room]")?.addEventListener("click", event => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) selectMode("3d");
  });
  find("trace").addEventListener("click",() => window.Architecture?.inspect(components[selection].connection));
  stage.addEventListener("keydown",event => {
    if (event.target !== stage) return;
    const binding = {
      ArrowLeft:cameraActions.left, ArrowRight:cameraActions.right,
      ArrowUp:() => moveCamera(0,.12), ArrowDown:() => moveCamera(0,-.12),
      "+":cameraActions.closer, "=":cameraActions.closer, "-":cameraActions.farther, Home:resetCamera,
    }[event.key];
    if (!binding) return;
    event.preventDefault();
    binding();
  });
  stage.addEventListener("wheel",event => {
    if (event.target !== canvas || document.activeElement !== stage) return;
    event.preventDefault();
    moveCamera(0,0,Math.exp(clamp(event.deltaY,-140,140)*.0016));
  }, {passive:false});
  stage.addEventListener("pointerdown",event => {
    if (event.target !== canvas || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === "mouse") stage.focus({preventScroll:true});
    pointers.set(event.pointerId,[event.clientX,event.clientY]);
  });
  stage.addEventListener("pointermove",event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const next = [event.clientX,event.clientY];
    const second = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId,next);
    if (!second) {
      moveCamera((previous[0]-next[0])*.009,(next[1]-previous[1])*.007);
      return;
    }
    const oldGap = Math.hypot(...difference(previous,second));
    const newGap = Math.hypot(...difference(next,second));
    if (oldGap > 5 && newGap > 5) moveCamera(0,0,clamp(oldGap/newGap,.83,1.20));
  });
  for (const eventName of ["pointerup","pointercancel","lostpointercapture"]) {
    stage.addEventListener(eventName,event => pointers.delete(event.pointerId));
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) requestDraw();
    else stopDrawing();
  });
  observer.observe(stage);
  new ResizeObserver(requestDraw).observe(stage);
  document.addEventListener("visibilitychange",() => document.hidden ? stopDrawing() : requestDraw());
  reduce.addEventListener("change",() => {
    find("3d").setAttribute("aria-disabled",String(reduce.matches));
    if (reduce.matches && mode === "3d") selectMode("2d","Reduced motion is enabled. The 2D schematic is active.");
  });
  showReadouts(sim.state);
  selectMode("2d",reduce.matches ? "Reduced motion is enabled. The 2D schematic is active." : "");

  window.PhoenixRoom = Object.freeze({
    selectMode, resetCamera, focus:contextualFocus,
    get mode() { return mode; },
    get diagnostics() {
      return {
        draws, framesPending:Number(Boolean(frame)), initialized:Boolean(renderer),
        subscriptions:Number(Boolean(unsubscribe)), width:renderer ? canvas.width : 0,
        height:renderer ? canvas.height : 0, initializationMs:lastInitializationMs,
      };
    },
  });
})();
