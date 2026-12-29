cmake_minimum_required(VERSION 3.16)
project(qone_cad_engine LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(OpenCASCADE REQUIRED)

add_executable(qone-cad-engine
  src/main.cpp
)

target_include_directories(qone-cad-engine PRIVATE ${OpenCASCADE_INCLUDE_DIR})

if(MSVC)
  target_compile_definitions(qone-cad-engine PRIVATE NOMINMAX _USE_MATH_DEFINES)
endif()

set(OCCT_CANDIDATE_LIBS
  TKernel
  TKMath
  TKG2d
  TKG3d
  TKGeomBase
  TKBRep
  TKGeomAlgo
  TKTopAlgo
  TKShHealing
  TKMesh
  TKLCAF
  TKCAF
  TKXCAF
  TKVCAF
  TKV3d
  TKXSBase
)

# OCCT 8.x uses TKDESTEP / TKDEIGES; OCCT 7.x uses TKXDESTEP / TKXDEIGES
foreach(lib_name IN ITEMS TKDESTEP TKXDESTEP TKDEIGES TKXDEIGES TKSTEP TKIGES)
  if(TARGET ${lib_name})
    list(APPEND OCCT_CANDIDATE_LIBS ${lib_name})
  endif()
endforeach()

set(OCCT_FOUND_LIBS "")
foreach(lib_name IN LISTS OCCT_CANDIDATE_LIBS)
  if(TARGET ${lib_name})
    list(APPEND OCCT_FOUND_LIBS ${lib_name})
  endif()
endforeach()

target_link_libraries(qone-cad-engine PRIVATE ${OCCT_FOUND_LIBS})
