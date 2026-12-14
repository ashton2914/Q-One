use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResourceRole {
    Owner,
    Contributor,
}

impl ResourceRole {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Contributor => "contributor",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "owner" => Some(Self::Owner),
            "contributor" => Some(Self::Contributor),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectAction {
    ViewProject,
    EditPartTree,
    ManageDrawingAdmins,
    EditDrawingFiles,
    SelectAnnotset,
    CreateChildUnit,
    EditUnitContents,
    ManageUnitLifecycleAndAcl,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct PermissionContext {
    pub is_member: bool,
    pub is_project_admin: bool,
    pub is_part_drawing_admin: bool,
    pub resource_role: Option<ResourceRole>,
    pub is_locked: bool,
}

pub fn authorize(ctx: &PermissionContext, action: ProjectAction) -> Result<(), &'static str> {
    if !ctx.is_member {
        return Err("Forbidden: user is not a member of this project.");
    }
    match action {
        ProjectAction::ViewProject | ProjectAction::CreateChildUnit => Ok(()),
        ProjectAction::EditPartTree | ProjectAction::ManageDrawingAdmins => {
            if ctx.is_project_admin {
                Ok(())
            } else {
                Err("Forbidden: Project Admin permission required.")
            }
        }
        ProjectAction::EditDrawingFiles | ProjectAction::SelectAnnotset => {
            if ctx.is_part_drawing_admin {
                Ok(())
            } else {
                Err("Forbidden: Part Drawing Admin permission required.")
            }
        }
        ProjectAction::EditUnitContents => {
            if ctx.is_locked {
                return Err("Forbidden: resource is locked.");
            }
            match ctx.resource_role {
                Some(ResourceRole::Owner | ResourceRole::Contributor) => Ok(()),
                None => Err("Forbidden: Owner or Contributor permission required."),
            }
        }
        ProjectAction::ManageUnitLifecycleAndAcl => match ctx.resource_role {
            Some(ResourceRole::Owner) => Ok(()),
            _ => Err("Forbidden: Resource Owner permission required."),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rbac_matrix_enforces_project_admin_drawing_admin_owner_contributor_and_locks() {
        let non_member = PermissionContext::default();
        assert!(authorize(&non_member, ProjectAction::ViewProject).is_err());

        let member = PermissionContext {
            is_member: true,
            ..Default::default()
        };
        assert!(authorize(&member, ProjectAction::ViewProject).is_ok());
        assert!(authorize(&member, ProjectAction::CreateChildUnit).is_ok());
        assert!(authorize(&member, ProjectAction::EditPartTree).is_err());
        assert!(authorize(&member, ProjectAction::EditDrawingFiles).is_err());
        assert!(authorize(&member, ProjectAction::EditUnitContents).is_err());

        let project_admin = PermissionContext {
            is_member: true,
            is_project_admin: true,
            ..Default::default()
        };
        assert!(authorize(&project_admin, ProjectAction::EditPartTree).is_ok());
        assert!(authorize(&project_admin, ProjectAction::ManageDrawingAdmins).is_ok());
        assert!(authorize(&project_admin, ProjectAction::EditDrawingFiles).is_err());

        let drawing_admin = PermissionContext {
            is_member: true,
            is_part_drawing_admin: true,
            ..Default::default()
        };
        assert!(authorize(&drawing_admin, ProjectAction::EditDrawingFiles).is_ok());
        assert!(authorize(&drawing_admin, ProjectAction::SelectAnnotset).is_ok());
        assert!(authorize(&drawing_admin, ProjectAction::EditPartTree).is_err());

        let contributor = PermissionContext {
            is_member: true,
            resource_role: Some(ResourceRole::Contributor),
            ..Default::default()
        };
        assert!(authorize(&contributor, ProjectAction::EditUnitContents).is_ok());
        assert!(authorize(&contributor, ProjectAction::ManageUnitLifecycleAndAcl).is_err());

        let locked_owner = PermissionContext {
            is_member: true,
            resource_role: Some(ResourceRole::Owner),
            is_locked: true,
            ..Default::default()
        };
        assert!(authorize(&locked_owner, ProjectAction::EditUnitContents).is_err());
        assert!(authorize(&locked_owner, ProjectAction::ManageUnitLifecycleAndAcl).is_ok());
    }
}
