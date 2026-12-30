#include <algorithm>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <unordered_map>
#include <vector>

#include <Bnd_Box.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <BRepBndLib.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepTools.hxx>
#include <IGESCAFControl_Reader.hxx>
#include <Message.hxx>
#include <Poly_Polygon3D.hxx>
#include <Poly_PolygonOnTriangulation.hxx>
#include <Poly_Triangulation.hxx>
#include <Quantity_Color.hxx>
#include <STEPCAFControl_Reader.hxx>
#include <TColgp_Array1OfPnt.hxx>
#include <TDataStd_Name.hxx>
#include <TDF_ChildIterator.hxx>
#include <TDF_Label.hxx>
#include <TDF_LabelSequence.hxx>
#include <TDocStd_Document.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_IndexedMapOfShape.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <XCAFApp_Application.hxx>
#include <XCAFDoc_ClippingPlaneTool.hxx>
#include <XCAFDoc_ColorTool.hxx>
#include <XCAFDoc_ColorType.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_LayerTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>
#include <XCAFDoc_View.hxx>
#include <XCAFDoc_ViewTool.hxx>
#include <XCAFView_Object.hxx>
#include <TDF_Tool.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

namespace fs = std::filesystem;

static std::string jsonEscape(const std::string& s) {
  std::ostringstream oss;
  for (unsigned char c : s) {
    switch (c) {
      case '"': oss << "\\\""; break;
      case '\\': oss << "\\\\"; break;
      case '\b': oss << "\\b"; break;
      case '\f': oss << "\\f"; break;
      case '\n': oss << "\\n"; break;
      case '\r': oss << "\\r"; break;
      case '\t': oss << "\\t"; break;
      default:
        if (c < 0x20) {
          oss << "\\u" << std::hex << std::setw(4) << std::setfill('0') << int(c) << std::dec;
        } else {
          oss << char(c);
        }
    }
  }
  return oss.str();
}

static void emitProgress(const std::string& stage, double progress, const std::string& message) {
  std::cout << "{\"stage\":\"" << jsonEscape(stage)
            << "\",\"progress\":" << std::fixed << std::setprecision(3) << progress
            << ",\"message\":\"" << jsonEscape(message) << "\"}\n"
            << std::flush;
}

static std::string getLabelName(const TDF_Label& label, const std::string& fallback) {
  if (label.IsNull()) return fallback;
  Handle(TDataStd_Name) nameAttr;
  if (label.FindAttribute(TDataStd_Name::GetID(), nameAttr)) {
    TCollection_AsciiString ascii(nameAttr->Get());
    std::string str = ascii.ToCString();
    if (!str.empty()) return str;
  }
  return fallback;
}

static bool getShapeOrLabelColor(
    const Handle(XCAFDoc_ColorTool)& colorTool,
    const TDF_Label& label,
    const TopoDS_Shape& shape,
    float outRgb[3]) {
  Quantity_Color col;
  if (!colorTool.IsNull()) {
    if ((!label.IsNull() &&
         (colorTool->GetColor(label, XCAFDoc_ColorSurf, col) ||
          colorTool->GetColor(label, XCAFDoc_ColorGen, col) ||
          colorTool->GetColor(label, XCAFDoc_ColorCurv, col))) ||
        (!shape.IsNull() && (colorTool->GetColor(shape, XCAFDoc_ColorSurf, col) ||
                             colorTool->GetColor(shape, XCAFDoc_ColorGen, col)))) {
      outRgb[0] = static_cast<float>(col.Red());
      outRgb[1] = static_cast<float>(col.Green());
      outRgb[2] = static_cast<float>(col.Blue());
      return true;
    }
  }
  return false;
}

struct BrepFaceRange {
  uint32_t faceIndex;
  uint32_t firstTriangle;
  uint32_t triangleCount;
  bool hasColor = false;
  float color[3] = {0.72f, 0.74f, 0.77f};
};

struct MeshData {
  std::string nodeId;
  float color[3] = {0.72f, 0.74f, 0.77f};
  bool isSolid = false;
  std::vector<float> positions;
  std::vector<float> normals;
  std::vector<uint32_t> indices;
  std::vector<float> edgePositions;
  std::vector<BrepFaceRange> brepFaces;
};

struct TreeNode {
  std::string id;
  std::string parentId;
  std::string name;
  bool isAssembly = false;
  bool visible = true;
  bool hasColor = false;
  float color[3] = {0.72f, 0.74f, 0.77f};
  int32_t meshIndex = -1;
};

struct EmbeddedView {
  std::string name;
  std::string projection; // "orthographic" | "perspective"
  double projectionPoint[3] = {0.0, 0.0, 0.0};
  double viewDirection[3] = {0.0, 0.0, 1.0};
  double upDirection[3] = {0.0, 1.0, 0.0};
  double zoomFactor = 1.0;
  double windowH = 0.0;
  double windowV = 0.0;
  std::vector<std::string> visibleNodeIds;
  bool hasClippingPlane = false;
  double clipNormal[3] = {1.0, 0.0, 0.0};
  double clipPoint[3] = {0.0, 0.0, 0.0};
};

static void extractShapeMesh(
    const TopoDS_Shape& shape,
    const TopLoc_Location& worldLoc,
    const Handle(XCAFDoc_ColorTool)& colorTool,
    const float defaultColor[3],
    MeshData& outMesh,
    float bboxMin[3],
    float bboxMax[3]) {
  gp_Trsf worldTrsf = worldLoc.Transformation();

  uint32_t faceIdx = 0;
  for (TopExp_Explorer exp(shape, TopAbs_FACE); exp.More(); exp.Next(), ++faceIdx) {
    const TopoDS_Face& face = TopoDS::Face(exp.Current());
    TopLoc_Location faceLoc;
    Handle(Poly_Triangulation) tri = BRep_Tool::Triangulation(face, faceLoc);
    if (tri.IsNull() || tri->NbNodes() == 0 || tri->NbTriangles() == 0) {
      continue;
    }

    TopLoc_Location combinedLoc = worldLoc * faceLoc;
    gp_Trsf trsf = combinedLoc.Transformation();
    bool reversed = (face.Orientation() == TopAbs_REVERSED);
    bool hasNormals = tri->HasNormals();

    uint32_t baseVertex = static_cast<uint32_t>(outMesh.positions.size() / 3);
    int nbNodes = tri->NbNodes();
    for (int i = 1; i <= nbNodes; ++i) {
      gp_Pnt p = tri->Node(i).Transformed(trsf);
      float x = static_cast<float>(p.X());
      float y = static_cast<float>(p.Y());
      float z = static_cast<float>(p.Z());
      outMesh.positions.push_back(x);
      outMesh.positions.push_back(y);
      outMesh.positions.push_back(z);

      bboxMin[0] = std::min(bboxMin[0], x);
      bboxMin[1] = std::min(bboxMin[1], y);
      bboxMin[2] = std::min(bboxMin[2], z);
      bboxMax[0] = std::max(bboxMax[0], x);
      bboxMax[1] = std::max(bboxMax[1], y);
      bboxMax[2] = std::max(bboxMax[2], z);

      if (hasNormals) {
        gp_Dir n = tri->Normal(i);
        gp_Vec nv(n.X(), n.Y(), n.Z());
        nv.Transform(trsf);
        if (reversed) nv.Reverse();
        if (nv.Magnitude() > 1e-9) nv.Normalize();
        outMesh.normals.push_back(static_cast<float>(nv.X()));
        outMesh.normals.push_back(static_cast<float>(nv.Y()));
        outMesh.normals.push_back(static_cast<float>(nv.Z()));
      } else {
        outMesh.normals.push_back(0.0f);
        outMesh.normals.push_back(0.0f);
        outMesh.normals.push_back(1.0f);
      }
    }

    uint32_t firstTriangle = static_cast<uint32_t>(outMesh.indices.size() / 3);
    int nbTris = tri->NbTriangles();
    for (int i = 1; i <= nbTris; ++i) {
      int n1, n2, n3;
      tri->Triangle(i).Get(n1, n2, n3);
      if (reversed) std::swap(n2, n3);
      uint32_t i0 = baseVertex + static_cast<uint32_t>(n1 - 1);
      uint32_t i1 = baseVertex + static_cast<uint32_t>(n2 - 1);
      uint32_t i2 = baseVertex + static_cast<uint32_t>(n3 - 1);
      outMesh.indices.push_back(i0);
      outMesh.indices.push_back(i1);
      outMesh.indices.push_back(i2);

      if (!hasNormals) {
        gp_Vec v0(outMesh.positions[i0 * 3], outMesh.positions[i0 * 3 + 1], outMesh.positions[i0 * 3 + 2]);
        gp_Vec v1(outMesh.positions[i1 * 3], outMesh.positions[i1 * 3 + 1], outMesh.positions[i1 * 3 + 2]);
        gp_Vec v2(outMesh.positions[i2 * 3], outMesh.positions[i2 * 3 + 1], outMesh.positions[i2 * 3 + 2]);
        gp_Vec fn = (v1 - v0).Crossed(v2 - v0);
        if (fn.Magnitude() > 1e-9) {
          fn.Normalize();
          for (uint32_t idx : {i0, i1, i2}) {
            outMesh.normals[idx * 3 + 0] = static_cast<float>(fn.X());
            outMesh.normals[idx * 3 + 1] = static_cast<float>(fn.Y());
            outMesh.normals[idx * 3 + 2] = static_cast<float>(fn.Z());
          }
        }
      }
    }

    BrepFaceRange range;
    range.faceIndex = faceIdx;
    range.firstTriangle = firstTriangle;
    range.triangleCount = static_cast<uint32_t>(nbTris);
    if (!colorTool.IsNull()) {
      Quantity_Color fcol;
      if (colorTool->GetColor(face, XCAFDoc_ColorSurf, fcol) ||
          colorTool->GetColor(face, XCAFDoc_ColorGen, fcol)) {
        range.hasColor = true;
        range.color[0] = static_cast<float>(fcol.Red());
        range.color[1] = static_cast<float>(fcol.Green());
        range.color[2] = static_cast<float>(fcol.Blue());
      } else {
        range.color[0] = defaultColor[0];
        range.color[1] = defaultColor[1];
        range.color[2] = defaultColor[2];
      }
    }
    outMesh.brepFaces.push_back(range);

    // Extract CAD contour edges bound to this face's triangulation
    for (TopExp_Explorer edgeExp(face, TopAbs_EDGE); edgeExp.More(); edgeExp.Next()) {
      const TopoDS_Edge& edge = TopoDS::Edge(edgeExp.Current());
      Handle(Poly_PolygonOnTriangulation) polyOnTri =
          BRep_Tool::PolygonOnTriangulation(edge, tri, faceLoc);
      if (!polyOnTri.IsNull() && polyOnTri->NbNodes() >= 2) {
        const auto& nodeIndices = polyOnTri->Nodes();
        for (int i = nodeIndices.Lower(); i < nodeIndices.Upper(); ++i) {
          gp_Pnt p1 = tri->Node(nodeIndices(i)).Transformed(trsf);
          gp_Pnt p2 = tri->Node(nodeIndices(i + 1)).Transformed(trsf);
          outMesh.edgePositions.push_back(static_cast<float>(p1.X()));
          outMesh.edgePositions.push_back(static_cast<float>(p1.Y()));
          outMesh.edgePositions.push_back(static_cast<float>(p1.Z()));
          outMesh.edgePositions.push_back(static_cast<float>(p2.X()));
          outMesh.edgePositions.push_back(static_cast<float>(p2.Y()));
          outMesh.edgePositions.push_back(static_cast<float>(p2.Z()));
        }
      }
    }
  }

  // Fallback for standalone 3D edge polygons if triangulation had no edge polygons
  if (outMesh.edgePositions.empty()) {
    for (TopExp_Explorer edgeExp(shape, TopAbs_EDGE); edgeExp.More(); edgeExp.Next()) {
      const TopoDS_Edge& edge = TopoDS::Edge(edgeExp.Current());
      TopLoc_Location edgeLoc;
      Handle(Poly_Polygon3D) poly3d = BRep_Tool::Polygon3D(edge, edgeLoc);
      if (!poly3d.IsNull() && poly3d->NbNodes() >= 2) {
        gp_Trsf trsf = (worldLoc * edgeLoc).Transformation();
        const auto& nodes = poly3d->Nodes();
        for (int i = nodes.Lower(); i < nodes.Upper(); ++i) {
          gp_Pnt p1 = nodes(i).Transformed(trsf);
          gp_Pnt p2 = nodes(i + 1).Transformed(trsf);
          outMesh.edgePositions.push_back(static_cast<float>(p1.X()));
          outMesh.edgePositions.push_back(static_cast<float>(p1.Y()));
          outMesh.edgePositions.push_back(static_cast<float>(p1.Z()));
          outMesh.edgePositions.push_back(static_cast<float>(p2.X()));
          outMesh.edgePositions.push_back(static_cast<float>(p2.Y()));
          outMesh.edgePositions.push_back(static_cast<float>(p2.Z()));
        }
      }
    }
  }
}

struct TraverseContext {
  Handle(XCAFDoc_ShapeTool) shapeTool;
  Handle(XCAFDoc_ColorTool) colorTool;
  Handle(XCAFDoc_LayerTool) layerTool;
  Handle(XCAFDoc_ViewTool) viewTool;
  Handle(XCAFDoc_ClippingPlaneTool) clippingPlaneTool;
  std::string fallbackRootName;
  std::vector<TreeNode> nodes;
  std::vector<MeshData> meshes;
  std::vector<EmbeddedView> embeddedViews;
  std::unordered_map<std::string, std::vector<std::string>> labelEntryToNodeIds;
  uint32_t nextId = 1;
  float bboxMin[3] = {1e30f, 1e30f, 1e30f};
  float bboxMax[3] = {-1e30f, -1e30f, -1e30f};
};

static std::string getLabelEntry(const TDF_Label& label) {
  if (label.IsNull()) return "";
  TCollection_AsciiString entry;
  TDF_Tool::Entry(label, entry);
  return entry.ToCString();
}

static bool isLabelVisibleInXcaf(
    const Handle(XCAFDoc_ColorTool)& colorTool,
    const Handle(XCAFDoc_LayerTool)& layerTool,
    const TDF_Label& label) {
  if (label.IsNull()) return true;
  if (!colorTool.IsNull() && !colorTool->IsVisible(label)) {
    return false;
  }
  if (!layerTool.IsNull()) {
    NCollection_Sequence<TDF_Label> layers;
    if (layerTool->GetLayers(label, layers) && layers.Length() > 0) {
      bool anyLayerVisible = false;
      for (int i = 1; i <= layers.Length(); ++i) {
        if (layerTool->IsVisible(layers.Value(i))) {
          anyLayerVisible = true;
          break;
        }
      }
      if (!anyLayerVisible) {
        return false;
      }
    }
  }
  return true;
}

static void traverseLabel(
    TraverseContext& ctx,
    const TDF_Label& label,
    const std::string& parentId,
    const TopLoc_Location& parentLoc,
    const float inheritedColor[3],
    bool hasInheritedColor,
    bool parentVisible = true) {
  TDF_Label refLabel = label;
  if (ctx.shapeTool->IsReference(label)) {
    ctx.shapeTool->GetReferredShape(label, refLabel);
  }

  TopLoc_Location localLoc = ctx.shapeTool->GetLocation(label);
  TopLoc_Location worldLoc = parentLoc * localLoc;

  TopoDS_Shape shape;
  ctx.shapeTool->GetShape(refLabel, shape);

  std::string nodeId = "n" + std::to_string(ctx.nextId++);
  auto isInternalRefName = [](const std::string& s) {
    return s.empty() || s.rfind("=>[", 0) == 0;
  };
  std::string name = getLabelName(label, "");
  if (isInternalRefName(name)) {
    name = getLabelName(refLabel, "");
  }
  if (isInternalRefName(name)) {
    name = "Part_" + nodeId;
  }
  if (parentId.empty() &&
      (name.empty() || name.rfind("Open CASCADE STEP translator", 0) == 0) &&
      !ctx.fallbackRootName.empty()) {
    name = ctx.fallbackRootName;
  }

  float nodeColor[3] = {inheritedColor[0], inheritedColor[1], inheritedColor[2]};
  bool hasColor = hasInheritedColor;
  float ownColor[3];
  if (getShapeOrLabelColor(ctx.colorTool, label, shape, ownColor) ||
      getShapeOrLabelColor(ctx.colorTool, refLabel, shape, ownColor)) {
    nodeColor[0] = ownColor[0];
    nodeColor[1] = ownColor[1];
    nodeColor[2] = ownColor[2];
    hasColor = true;
  }

  bool isVisible = parentVisible &&
      isLabelVisibleInXcaf(ctx.colorTool, ctx.layerTool, label) &&
      (refLabel == label || isLabelVisibleInXcaf(ctx.colorTool, ctx.layerTool, refLabel));

  bool isAssembly = ctx.shapeTool->IsAssembly(refLabel);

  std::string labelEntry = getLabelEntry(label);
  if (!labelEntry.empty()) {
    ctx.labelEntryToNodeIds[labelEntry].push_back(nodeId);
  }
  std::string refEntry = getLabelEntry(refLabel);
  if (!refEntry.empty() && refEntry != labelEntry) {
    ctx.labelEntryToNodeIds[refEntry].push_back(nodeId);
  }

  TreeNode node;
  node.id = nodeId;
  node.parentId = parentId;
  node.name = name;
  node.isAssembly = isAssembly;
  node.visible = isVisible;
  node.hasColor = hasColor;
  node.color[0] = nodeColor[0];
  node.color[1] = nodeColor[1];
  node.color[2] = nodeColor[2];

  if (isAssembly) {
    ctx.nodes.push_back(node);
    NCollection_Sequence<TDF_Label> components;
    ctx.shapeTool->GetComponents(refLabel, components);
    for (int i = 1; i <= components.Length(); ++i) {
      traverseLabel(ctx, components.Value(i), nodeId, worldLoc, nodeColor, hasColor, isVisible);
    }
  } else if (!shape.IsNull()) {
    // Split multi-body compounds (solids + free shells + free faces) into individual tree parts.
    // Note: Do NOT expand XCAFDoc_ShapeTool::GetSubShapes() here — in STEP files it holds
    // styled face/edge metadata labels rather than a full geometric decomposition.
    std::vector<TopoDS_Shape> bodies;
    for (TopExp_Explorer exp(shape, TopAbs_SOLID); exp.More(); exp.Next()) {
      bodies.push_back(exp.Current());
    }
    for (TopExp_Explorer exp(shape, TopAbs_SHELL, TopAbs_SOLID); exp.More(); exp.Next()) {
      bodies.push_back(exp.Current());
    }
    if (!bodies.empty()) {
      TopoDS_Compound freeFaces;
      BRep_Builder freeBuilder;
      freeBuilder.MakeCompound(freeFaces);
      bool hasFreeFaces = false;
      for (TopExp_Explorer exp(shape, TopAbs_FACE, TopAbs_SHELL); exp.More(); exp.Next()) {
        freeBuilder.Add(freeFaces, exp.Current());
        hasFreeFaces = true;
      }
      if (hasFreeFaces) {
        bodies.push_back(freeFaces);
      }
    }

    if (bodies.size() > 1) {
      node.isAssembly = true;
      ctx.nodes.push_back(node);
      for (size_t b = 0; b < bodies.size(); ++b) {
        const TopoDS_Shape& body = bodies[b];
        std::string childId = "n" + std::to_string(ctx.nextId++);
        std::string childName = name + " #" + std::to_string(b + 1);
        float childColor[3] = {nodeColor[0], nodeColor[1], nodeColor[2]};
        bool childHasColor = hasColor;

        TDF_Label subLabel;
        if (ctx.shapeTool->FindShape(body, subLabel, false)) {
          std::string foundName = getLabelName(subLabel, "");
          if (!foundName.empty()) childName = foundName;
          float c[3];
          if (getShapeOrLabelColor(ctx.colorTool, subLabel, body, c)) {
            childColor[0] = c[0];
            childColor[1] = c[1];
            childColor[2] = c[2];
            childHasColor = true;
          }
        } else {
          float c[3];
          if (getShapeOrLabelColor(ctx.colorTool, TDF_Label(), body, c)) {
            childColor[0] = c[0];
            childColor[1] = c[1];
            childColor[2] = c[2];
            childHasColor = true;
          }
        }

        TreeNode childNode;
        childNode.id = childId;
        childNode.parentId = nodeId;
        childNode.name = childName;
        childNode.isAssembly = false;
        childNode.visible = isVisible;
        childNode.hasColor = childHasColor;
        childNode.color[0] = childColor[0];
        childNode.color[1] = childColor[1];
        childNode.color[2] = childColor[2];

        MeshData mesh;
        mesh.nodeId = childId;
        mesh.isSolid = TopExp_Explorer(body, TopAbs_SOLID).More();
        mesh.color[0] = childColor[0];
        mesh.color[1] = childColor[1];
        mesh.color[2] = childColor[2];
        extractShapeMesh(body, worldLoc, ctx.colorTool, childColor, mesh, ctx.bboxMin, ctx.bboxMax);
        if (!mesh.positions.empty() && !mesh.indices.empty()) {
          childNode.meshIndex = static_cast<int32_t>(ctx.meshes.size());
          ctx.meshes.push_back(std::move(mesh));
        }
        ctx.nodes.push_back(std::move(childNode));
      }
    } else {
      MeshData mesh;
      mesh.nodeId = nodeId;
      mesh.isSolid = TopExp_Explorer(shape, TopAbs_SOLID).More();
      mesh.color[0] = nodeColor[0];
      mesh.color[1] = nodeColor[1];
      mesh.color[2] = nodeColor[2];
      extractShapeMesh(shape, worldLoc, ctx.colorTool, nodeColor, mesh, ctx.bboxMin, ctx.bboxMax);
      if (!mesh.positions.empty() && !mesh.indices.empty()) {
        node.meshIndex = static_cast<int32_t>(ctx.meshes.size());
        ctx.meshes.push_back(std::move(mesh));
      }
      ctx.nodes.push_back(std::move(node));
    }
  }
}

int main(int argc, char** argv) {
  Message::DefaultMessenger()->RemovePrinters(STANDARD_TYPE(Message_Printer));

  std::string inputPath;
  std::string outputPath;
  double linearDeflection = -1.0;
  double angularDeflection = 0.5;

  for (int i = 1; i < argc; ++i) {
    std::string arg = argv[i];
    if (arg == "--input" && i + 1 < argc) {
      inputPath = argv[++i];
    } else if (arg == "--output" && i + 1 < argc) {
      outputPath = argv[++i];
    } else if (arg == "--linear-deflection" && i + 1 < argc) {
      linearDeflection = std::stod(argv[++i]);
    } else if (arg == "--angular-deflection" && i + 1 < argc) {
      angularDeflection = std::stod(argv[++i]);
    }
  }

  if (inputPath.empty() || outputPath.empty()) {
    std::cerr << "Usage: qone-cad-engine --input <model> --output <out.qmesh>\n";
    return 2;
  }

  std::string ext = fs::path(inputPath).extension().string();
  std::transform(ext.begin(), ext.end(), ext.begin(), ::tolower);

  emitProgress("reading", 0.05, "Reading CAD file...");

  Handle(XCAFApp_Application) app = XCAFApp_Application::GetApplication();
  Handle(TDocStd_Document) doc;
  app->NewDocument("MDTV-XCAF", doc);

  TraverseContext ctx;
  ctx.shapeTool = XCAFDoc_DocumentTool::ShapeTool(doc->Main());
  ctx.colorTool = XCAFDoc_DocumentTool::ColorTool(doc->Main());
  ctx.layerTool = XCAFDoc_DocumentTool::LayerTool(doc->Main());
  ctx.viewTool = XCAFDoc_DocumentTool::ViewTool(doc->Main());
  ctx.clippingPlaneTool = XCAFDoc_DocumentTool::ClippingPlaneTool(doc->Main());
  ctx.fallbackRootName = fs::path(inputPath).stem().string();

  TopoDS_Compound rootCompound;
  BRep_Builder builder;
  builder.MakeCompound(rootCompound);

  bool isXcaf = false;
  if (ext == ".step" || ext == ".stp") {
    STEPCAFControl_Reader reader;
    reader.SetColorMode(true);
    reader.SetNameMode(true);
    reader.SetLayerMode(true);
    reader.SetViewMode(true);
    if (reader.ReadFile(inputPath.c_str()) != IFSelect_RetDone) {
      std::cerr << "Failed to read STEP file: " << inputPath << "\n";
      return 1;
    }
    emitProgress("reading", 0.25, "Transferring STEP assembly...");
    if (!reader.Transfer(doc)) {
      std::cerr << "Failed to transfer STEP document.\n";
      return 1;
    }
    isXcaf = true;
  } else if (ext == ".iges" || ext == ".igs") {
    IGESCAFControl_Reader reader;
    reader.SetColorMode(true);
    reader.SetNameMode(true);
    if (reader.ReadFile(inputPath.c_str()) != IFSelect_RetDone) {
      std::cerr << "Failed to read IGES file: " << inputPath << "\n";
      return 1;
    }
    emitProgress("reading", 0.25, "Transferring IGES assembly...");
    if (!reader.Transfer(doc)) {
      std::cerr << "Failed to transfer IGES document.\n";
      return 1;
    }
    isXcaf = true;
  } else if (ext == ".brep") {
    TopoDS_Shape brepShape;
    BRep_Builder brepBuilder;
    if (!BRepTools::Read(brepShape, inputPath.c_str(), brepBuilder)) {
      std::cerr << "Failed to read BREP file: " << inputPath << "\n";
      return 1;
    }
    builder.Add(rootCompound, brepShape);
  } else {
    std::cerr << "Unsupported CAD format: " << ext << "\n";
    return 2;
  }

  NCollection_Sequence<TDF_Label> freeShapes;
  if (isXcaf) {
    ctx.shapeTool->GetFreeShapes(freeShapes);
    for (int i = 1; i <= freeShapes.Length(); ++i) {
      TopoDS_Shape s;
      if (ctx.shapeTool->GetShape(freeShapes.Value(i), s) && !s.IsNull()) {
        builder.Add(rootCompound, s);
      }
    }
  }

  // Adaptive linear deflection if not specified
  if (linearDeflection <= 0.0) {
    Bnd_Box bnd;
    BRepBndLib::Add(rootCompound, bnd);
    if (!bnd.IsVoid()) {
      double xmin, ymin, zmin, xmax, ymax, zmax;
      bnd.Get(xmin, ymin, zmin, xmax, ymax, zmax);
      double dx = xmax - xmin, dy = ymax - ymin, dz = zmax - zmin;
      double diag = std::sqrt(dx * dx + dy * dy + dz * dz);
      linearDeflection = std::clamp(diag * 0.0015, 0.02, 2.0);
    } else {
      linearDeflection = 0.1;
    }
  }

  emitProgress("tessellating", 0.45, "Tessellating B-Rep geometry...");
  BRepMesh_IncrementalMesh mesher(rootCompound, linearDeflection, false, angularDeflection, true);
  mesher.Perform();

  emitProgress("extracting", 0.75, "Extracting part tree and meshes...");
  float defaultColor[3] = {0.72f, 0.74f, 0.77f};
  if (isXcaf) {
    for (int i = 1; i <= freeShapes.Length(); ++i) {
      traverseLabel(ctx, freeShapes.Value(i), "", TopLoc_Location(), defaultColor, false, true);
    }
    if (!ctx.viewTool.IsNull()) {
      NCollection_Sequence<TDF_Label> viewLabels;
      ctx.viewTool->GetViewLabels(viewLabels);
      for (int i = 1; i <= viewLabels.Length(); ++i) {
        const TDF_Label& vLabel = viewLabels.Value(i);
        Handle(XCAFDoc_View) viewAttr;
        if (!vLabel.FindAttribute(XCAFDoc_View::GetID(), viewAttr) || viewAttr.IsNull()) {
          continue;
        }
        Handle(XCAFView_Object) obj = viewAttr->GetObject();
        if (obj.IsNull()) continue;

        EmbeddedView ev;
        if (!obj->Name().IsNull()) {
          ev.name = obj->Name()->ToCString();
        }
        if (ev.name.empty()) {
          ev.name = getLabelName(vLabel, "View " + std::to_string(ctx.embeddedViews.size() + 1));
        }
        ev.projection = (obj->Type() == XCAFView_ProjectionType_Central)
            ? "perspective"
            : "orthographic";
        gp_Pnt pp = obj->ProjectionPoint();
        gp_Dir vd = obj->ViewDirection();
        gp_Dir ud = obj->UpDirection();
        ev.projectionPoint[0] = pp.X(); ev.projectionPoint[1] = pp.Y(); ev.projectionPoint[2] = pp.Z();
        ev.viewDirection[0] = vd.X(); ev.viewDirection[1] = vd.Y(); ev.viewDirection[2] = vd.Z();
        ev.upDirection[0] = ud.X(); ev.upDirection[1] = ud.Y(); ev.upDirection[2] = ud.Z();
        ev.zoomFactor = obj->ZoomFactor();
        ev.windowH = obj->WindowHorizontalSize();
        ev.windowV = obj->WindowVerticalSize();

        NCollection_Sequence<TDF_Label> refShapes;
        if (ctx.viewTool->GetRefShapeLabel(vLabel, refShapes)) {
          for (int s = 1; s <= refShapes.Length(); ++s) {
            auto it = ctx.labelEntryToNodeIds.find(getLabelEntry(refShapes.Value(s)));
            if (it != ctx.labelEntryToNodeIds.end()) {
              for (const auto& nid : it->second) {
                ev.visibleNodeIds.push_back(nid);
              }
            }
          }
        }

        if (!ctx.clippingPlaneTool.IsNull()) {
          NCollection_Sequence<TDF_Label> clipLabels;
          if (ctx.viewTool->GetRefClippingPlaneLabel(vLabel, clipLabels) && clipLabels.Length() > 0) {
            gp_Pln pln;
            TCollection_ExtendedString cname;
            bool capping = false;
            if (ctx.clippingPlaneTool->GetClippingPlane(clipLabels.Value(1), pln, cname, capping)) {
              ev.hasClippingPlane = true;
              gp_Dir pn = pln.Axis().Direction();
              gp_Pnt po = pln.Location();
              ev.clipNormal[0] = pn.X(); ev.clipNormal[1] = pn.Y(); ev.clipNormal[2] = pn.Z();
              ev.clipPoint[0] = po.X(); ev.clipPoint[1] = po.Y(); ev.clipPoint[2] = po.Z();
            }
          }
        }

        ctx.embeddedViews.push_back(std::move(ev));
      }
    }
  } else {
    MeshData mesh;
    mesh.nodeId = "n1";
    mesh.isSolid = TopExp_Explorer(rootCompound, TopAbs_SOLID).More();
    extractShapeMesh(rootCompound, TopLoc_Location(), ctx.colorTool, defaultColor, mesh, ctx.bboxMin, ctx.bboxMax);
    TreeNode node;
    node.id = "n1";
    node.name = fs::path(inputPath).stem().string();
    if (!mesh.positions.empty() && !mesh.indices.empty()) {
      node.meshIndex = 0;
      ctx.meshes.push_back(std::move(mesh));
    }
    ctx.nodes.push_back(std::move(node));
  }

  if (ctx.meshes.empty()) {
    ctx.bboxMin[0] = ctx.bboxMin[1] = ctx.bboxMin[2] = 0.0f;
    ctx.bboxMax[0] = ctx.bboxMax[1] = ctx.bboxMax[2] = 0.0f;
  }

  emitProgress("writing", 0.90, "Writing .qmesh binary cache...");

  // Build binary payload offsets (relative to start of binary section)
  uint64_t binOffset = 0;
  struct MeshOffsets {
    uint64_t posOffset;
    uint64_t normOffset;
    uint64_t idxOffset;
    uint64_t edgeOffset;
  };
  std::vector<MeshOffsets> offsets(ctx.meshes.size());
  for (size_t i = 0; i < ctx.meshes.size(); ++i) {
    const auto& m = ctx.meshes[i];
    offsets[i].posOffset = binOffset;
    binOffset += m.positions.size() * sizeof(float);
    offsets[i].normOffset = binOffset;
    binOffset += m.normals.size() * sizeof(float);
    offsets[i].idxOffset = binOffset;
    binOffset += m.indices.size() * sizeof(uint32_t);
    offsets[i].edgeOffset = binOffset;
    binOffset += m.edgePositions.size() * sizeof(float);
  }

  std::ostringstream hdr;
  hdr << "{\"cacheVersion\":5,\"nodes\":[";
  for (size_t i = 0; i < ctx.nodes.size(); ++i) {
    const auto& n = ctx.nodes[i];
    if (i > 0) hdr << ",";
    hdr << "{\"id\":\"" << jsonEscape(n.id) << "\","
        << "\"parentId\":" << (n.parentId.empty() ? "null" : ("\"" + jsonEscape(n.parentId) + "\"")) << ","
        << "\"name\":\"" << jsonEscape(n.name) << "\","
        << "\"isAssembly\":" << (n.isAssembly ? "true" : "false") << ","
        << "\"visible\":" << (n.visible ? "true" : "false") << ","
        << "\"color\":[" << n.color[0] << "," << n.color[1] << "," << n.color[2] << "],"
        << "\"meshIndex\":" << n.meshIndex << "}";
  }
  hdr << "],\"meshes\":[";
  for (size_t i = 0; i < ctx.meshes.size(); ++i) {
    const auto& m = ctx.meshes[i];
    const auto& off = offsets[i];
    if (i > 0) hdr << ",";
    hdr << "{\"nodeId\":\"" << jsonEscape(m.nodeId) << "\","
        << "\"color\":[" << m.color[0] << "," << m.color[1] << "," << m.color[2] << "],"
        << "\"isSolid\":" << (m.isSolid ? "true" : "false") << ","
        << "\"vertexCount\":" << (m.positions.size() / 3) << ","
        << "\"indexCount\":" << m.indices.size() << ","
        << "\"edgeVertexCount\":" << (m.edgePositions.size() / 3) << ","
        << "\"posOffset\":" << off.posOffset << ","
        << "\"normOffset\":" << off.normOffset << ","
        << "\"idxOffset\":" << off.idxOffset << ","
        << "\"edgeOffset\":" << off.edgeOffset << ","
        << "\"brepFaces\":[";
    for (size_t f = 0; f < m.brepFaces.size(); ++f) {
      const auto& bf = m.brepFaces[f];
      if (f > 0) hdr << ",";
      hdr << "{\"faceIndex\":" << bf.faceIndex
          << ",\"firstTriangle\":" << bf.firstTriangle
          << ",\"triangleCount\":" << bf.triangleCount;
      if (bf.hasColor) {
        hdr << ",\"color\":[" << bf.color[0] << "," << bf.color[1] << "," << bf.color[2] << "]";
      }
      hdr << "}";
    }
    hdr << "]}";
  }
  hdr << "],\"embeddedViews\":[";
  for (size_t v = 0; v < ctx.embeddedViews.size(); ++v) {
    const auto& ev = ctx.embeddedViews[v];
    if (v > 0) hdr << ",";
    hdr << "{\"name\":\"" << jsonEscape(ev.name) << "\","
        << "\"projection\":\"" << jsonEscape(ev.projection) << "\","
        << "\"projectionPoint\":[" << ev.projectionPoint[0] << "," << ev.projectionPoint[1] << "," << ev.projectionPoint[2] << "],"
        << "\"viewDirection\":[" << ev.viewDirection[0] << "," << ev.viewDirection[1] << "," << ev.viewDirection[2] << "],"
        << "\"upDirection\":[" << ev.upDirection[0] << "," << ev.upDirection[1] << "," << ev.upDirection[2] << "],"
        << "\"zoomFactor\":" << ev.zoomFactor << ","
        << "\"windowH\":" << ev.windowH << ","
        << "\"windowV\":" << ev.windowV << ","
        << "\"visibleNodeIds\":[";
    for (size_t s = 0; s < ev.visibleNodeIds.size(); ++s) {
      if (s > 0) hdr << ",";
      hdr << "\"" << jsonEscape(ev.visibleNodeIds[s]) << "\"";
    }
    hdr << "]";
    if (ev.hasClippingPlane) {
      hdr << ",\"clippingPlane\":{\"normal\":[" << ev.clipNormal[0] << "," << ev.clipNormal[1] << "," << ev.clipNormal[2] << "],"
          << "\"point\":[" << ev.clipPoint[0] << "," << ev.clipPoint[1] << "," << ev.clipPoint[2] << "]}";
    }
    hdr << "}";
  }
  hdr << "],\"bbox\":{\"min\":[" << ctx.bboxMin[0] << "," << ctx.bboxMin[1] << "," << ctx.bboxMin[2]
      << "],\"max\":[" << ctx.bboxMax[0] << "," << ctx.bboxMax[1] << "," << ctx.bboxMax[2] << "]}}";

  std::string hdrStr = hdr.str();
  uint32_t version = 1;
  uint32_t hdrLen = static_cast<uint32_t>(hdrStr.size());
  uint32_t padLen = (4 - ((12 + hdrLen) % 4)) % 4;

  std::ofstream out(outputPath, std::ios::binary | std::ios::trunc);
  if (!out) {
    std::cerr << "Failed to open output file: " << outputPath << "\n";
    return 1;
  }
  out.write("QMSH", 4);
  out.write(reinterpret_cast<const char*>(&version), 4);
  out.write(reinterpret_cast<const char*>(&hdrLen), 4);
  out.write(hdrStr.data(), hdrStr.size());
  if (padLen > 0) {
    char zeros[4] = {0, 0, 0, 0};
    out.write(zeros, padLen);
  }
  for (const auto& m : ctx.meshes) {
    if (!m.positions.empty()) {
      out.write(reinterpret_cast<const char*>(m.positions.data()), m.positions.size() * sizeof(float));
    }
    if (!m.normals.empty()) {
      out.write(reinterpret_cast<const char*>(m.normals.data()), m.normals.size() * sizeof(float));
    }
    if (!m.indices.empty()) {
      out.write(reinterpret_cast<const char*>(m.indices.data()), m.indices.size() * sizeof(uint32_t));
    }
    if (!m.edgePositions.empty()) {
      out.write(reinterpret_cast<const char*>(m.edgePositions.data()), m.edgePositions.size() * sizeof(float));
    }
  }
  out.close();

  emitProgress("done", 1.0, "Completed.");
  return 0;
}
