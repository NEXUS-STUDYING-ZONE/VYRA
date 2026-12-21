// Tiny ASCII FBX 7.4: root -> child(0,1,0) -> tip(0,1,0); child rotates about Z 0 -> 90 deg over 1 s.
// Analytic check: at t=0.5 (45 deg) tip = child + Rz(45deg)*(0,1,0) = (-0.7071, 1.7071, 0).
export const SECOND = 46186158000;
export function asciiFbx() {
  const model = (id, name, t) => `  Model: ${id}, "Model::${name}", "LimbNode" {
    Version: 232
    Properties70:  {
      P: "Lcl Translation", "Lcl Translation", "", "A",${t.join(',')}
      P: "Lcl Rotation", "Lcl Rotation", "", "A",0,0,0
      P: "Lcl Scaling", "Lcl Scaling", "", "A",1,1,1
    }
  }`;
  return `; FBX 7.4.0 project file
FBXHeaderExtension:  {
  FBXHeaderVersion: 1003
  FBXVersion: 7400
}
GlobalSettings:  {
  Version: 1000
  Properties70:  {
    P: "UpAxis", "int", "Integer", "",1
    P: "UpAxisSign", "int", "Integer", "",1
    P: "FrontAxis", "int", "Integer", "",2
    P: "FrontAxisSign", "int", "Integer", "",1
    P: "CoordAxis", "int", "Integer", "",0
    P: "CoordAxisSign", "int", "Integer", "",1
    P: "UnitScaleFactor", "double", "Number", "",100
    P: "OriginalUnitScaleFactor", "double", "Number", "",100
  }
}
Objects:  {
  NodeAttribute: 1001, "NodeAttribute::", "LimbNode" {
    TypeFlags: "Skeleton"
  }
  NodeAttribute: 1002, "NodeAttribute::", "LimbNode" {
    TypeFlags: "Skeleton"
  }
  NodeAttribute: 1003, "NodeAttribute::", "LimbNode" {
    TypeFlags: "Skeleton"
  }
${model(2001, 'root', [0, 0, 0])}
${model(2002, 'child', [0, 1, 0])}
${model(2003, 'tip', [0, 1, 0])}
  AnimationStack: 3001, "AnimStack::Take 001", "" {
    Properties70:  {
      P: "LocalStart", "KTime", "Time", "",0
      P: "LocalStop", "KTime", "Time", "",${SECOND}
      P: "ReferenceStart", "KTime", "Time", "",0
      P: "ReferenceStop", "KTime", "Time", "",${SECOND}
    }
  }
  AnimationLayer: 3002, "AnimLayer::BaseLayer", "" {
  }
  AnimationCurveNode: 3003, "AnimCurveNode::R", "" {
    Properties70:  {
      P: "d|X", "Number", "", "A",0
      P: "d|Y", "Number", "", "A",0
      P: "d|Z", "Number", "", "A",0
    }
  }
  AnimationCurve: 3004, "AnimCurve::", "" {
    Default: 0
    KeyVer: 4008
    KeyTime: *2 {
      a: 0,${SECOND}
    }
    KeyValueFloat: *2 {
      a: 0,90
    }
    KeyAttrFlags: *1 {
      a: 8456
    }
    KeyAttrDataFloat: *4 {
      a: 0,0,218434821,0
    }
    KeyAttrRefCount: *1 {
      a: 2
    }
  }
}
Connections:  {
  C: "OO",2001,0
  C: "OO",2002,2001
  C: "OO",2003,2002
  C: "OO",1001,2001
  C: "OO",1002,2002
  C: "OO",1003,2003
  C: "OO",3002,3001
  C: "OO",3003,3002
  C: "OP",3003,2002, "Lcl Rotation"
  C: "OP",3004,3003, "d|Z"
}
`;
}
